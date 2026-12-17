import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Users,
    Plus,
    Upload,
    Download,
    Search,
    Trash2,
    Edit2,
    CheckCircle2,
    XCircle,
    AlertTriangle,
    Clock,
    FileSpreadsheet,
    X,
    Link2,
    UserCheck,
    RefreshCw,
    ChevronLeft,
    ChevronRight,
    MessageSquare,
} from 'lucide-react';
import type { SmsCampaignRecipientReport, SmsCampaignReport, User } from '../../types';
import {
    addSmsRecipientReport,
    bulkUpsertSmsRecipientReports,
    classifyDeliveryStatus,
    compareCampaignAndRecipientTimes,
    computeDeliveryBreakdownByCampaign,
    deleteSmsRecipientReport,
    deleteSmsRecipientsByCampaign,
    detectSmsSpreadsheetKind,
    exportSmsRecipientsToCsv,
    exportSmsRecipientsToExcel,
    findRelatedCampaignsByTime,
    formatMinutesDeltaFa,
    normalizeIranPhone10,
    parseRowsToSmsRecipients,
    parseSpreadsheetFileToRows,
    reassignRecipientsCampaignCode,
    syncCampaignFromRecipientLogs,
    toEnglishDigitsSms,
    updateSmsRecipientReport,
} from '../../utils/smsCampaignReportsStore';

interface SmsRecipientReportsSectionProps {
    campaigns: SmsCampaignReport[];
    recipients: SmsCampaignRecipientReport[];
    selectedCampaignCode: string;
    onSelectCampaignCode: (code: string) => void;
    crmUsers: User[];
    isLoadingCrmUsers?: boolean;
    onReloadCrmUsers?: () => void;
    onRefreshAll: () => void;
    showToast: (msg: string, type?: 'success' | 'error') => void;
    onOpenCampaignModalForCode?: (code: string) => void;
    externalImportRequest?: {
        fileName: string;
        rows: Array<Omit<SmsCampaignRecipientReport, 'id'>>;
    } | null;
    onClearExternalImport?: () => void;
}

const ITEMS_PER_PAGE = 50;

const SEND_STATUS_SUGGESTIONS = ['ارسال شده', 'ارسال نشده', 'در صف ارسال'];
const DELIVERY_STATUS_SUGGESTIONS = [
    'رسیده به گوشی',
    'نرسیده به گوشی',
    'عدم پذیرش اپراتور',
    'بلک لیست',
    'در انتظار گزارش',
];

export const SmsRecipientReportsSection: React.FC<SmsRecipientReportsSectionProps> = ({
    campaigns,
    recipients,
    selectedCampaignCode,
    onSelectCampaignCode,
    crmUsers,
    isLoadingCrmUsers = false,
    onReloadCrmUsers,
    onRefreshAll,
    showToast,
    externalImportRequest,
    onClearExternalImport,
}) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [sendStatusFilter, setSendStatusFilter] = useState<string>('ALL');
    const [deliveryCategoryFilter, setDeliveryCategoryFilter] = useState<string>('ALL');
    const [crmMatchFilter, setCrmMatchFilter] = useState<'ALL' | 'MATCHED' | 'UNMATCHED'>('ALL');
    const [currentPage, setCurrentPage] = useState(1);

    // Single create/edit modal
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingItem, setEditingItem] = useState<SmsCampaignRecipientReport | null>(null);
    const [formState, setFormState] = useState({
        recipientNumber: '',
        sentAt: '',
        sendStatus: 'ارسال شده',
        deliveryStatus: 'رسیده به گوشی',
        trackingCode: '',
        campaignCode: '',
        notes: '',
    });

    // Import preview modal
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [importPreviewOpen, setImportPreviewOpen] = useState(false);
    const [importFileName, setImportFileName] = useState('');
    const [pendingImports, setPendingImports] = useState<Array<Omit<SmsCampaignRecipientReport, 'id'>>>([]);
    const [importFallbackCode, setImportFallbackCode] = useState('');
    const [autoSyncCampaignAfterImport, setAutoSyncCampaignAfterImport] = useState(true);

    useEffect(() => {
        if (externalImportRequest && externalImportRequest.rows.length > 0) {
            const fallback = selectedCampaignCode !== 'ALL' ? selectedCampaignCode : '';
            const timeMatches = findRelatedCampaignsByTime(externalImportRequest.rows, campaigns);
            setImportFileName(externalImportRequest.fileName);
            setPendingImports(externalImportRequest.rows);
            setImportFallbackCode(fallback || timeMatches[0]?.campaign.code || campaigns[0]?.code || '');
            setImportPreviewOpen(true);
            onClearExternalImport?.();
        }
    }, [externalImportRequest, selectedCampaignCode, campaigns, onClearExternalImport]);

    const campaignMap = useMemo(() => {
        const map = new Map<string, SmsCampaignReport>();
        campaigns.forEach((c) => map.set(toEnglishDigitsSms(c.code).trim(), c));
        return map;
    }, [campaigns]);

    const campaignTitleMap = useMemo(() => {
        const map = new Map<string, string>();
        campaigns.forEach((c) => map.set(toEnglishDigitsSms(c.code).trim(), c.title));
        return map;
    }, [campaigns]);

    const crmUserByPhone10 = useMemo(() => {
        const map = new Map<string, User>();
        crmUsers.forEach((u) => {
            const rawPhone =
                u.Number ||
                (u as any).number ||
                (u as any).mobile ||
                (u as any).phone ||
                '';
            const p10 = normalizeIranPhone10(rawPhone);
            if (p10 && !map.has(p10)) {
                map.set(p10, u);
            }
        });
        return map;
    }, [crmUsers]);

    const allCampaignCodesInRecipients = useMemo(() => {
        const set = new Set<string>();
        recipients.forEach((r) => {
            const c = toEnglishDigitsSms(r.campaignCode).trim();
            if (c) set.add(c);
        });
        return Array.from(set);
    }, [recipients]);

    const unmatchedCampaignCodes = useMemo(() => {
        return allCampaignCodesInRecipients.filter((code) => !campaignMap.has(code));
    }, [allCampaignCodesInRecipients, campaignMap]);

    const recipientsByCodeMap = useMemo(() => {
        const map = new Map<string, SmsCampaignRecipientReport[]>();
        recipients.forEach((r) => {
            const c = toEnglishDigitsSms(r.campaignCode).trim() || 'بدون_کد';
            const arr = map.get(c) || [];
            arr.push(r);
            map.set(c, arr);
        });
        return map;
    }, [recipients]);

    const filteredRecipients = useMemo(() => {
        const q = toEnglishDigitsSms(searchQuery).trim().toLowerCase();
        const normSelectedCode =
            selectedCampaignCode && selectedCampaignCode !== 'ALL'
                ? toEnglishDigitsSms(selectedCampaignCode).trim()
                : '';

        return recipients.filter((r) => {
            const itemCode = toEnglishDigitsSms(r.campaignCode).trim();
            if (normSelectedCode && itemCode !== normSelectedCode) return false;

            if (sendStatusFilter !== 'ALL' && r.sendStatus !== sendStatusFilter) return false;

            const cat = classifyDeliveryStatus(r.deliveryStatus, r.sendStatus);
            if (deliveryCategoryFilter !== 'ALL' && cat !== deliveryCategoryFilter) return false;

            const p10 = normalizeIranPhone10(r.recipientNumber);
            const matchedUser = crmUserByPhone10.get(p10);
            if (crmMatchFilter === 'MATCHED' && !matchedUser) return false;
            if (crmMatchFilter === 'UNMATCHED' && matchedUser) return false;

            if (q) {
                const campaignTitle = (campaignTitleMap.get(itemCode) || '').toLowerCase();
                const userName = (matchedUser?.FullName || '').toLowerCase();
                const phoneMatch =
                    toEnglishDigitsSms(r.recipientNumber).toLowerCase().includes(q) || p10.includes(q);
                const codeMatch =
                    itemCode.toLowerCase().includes(q) ||
                    (r.trackingCode || '').toLowerCase().includes(q) ||
                    campaignTitle.includes(q) ||
                    userName.includes(q);
                if (!phoneMatch && !codeMatch) return false;
            }
            return true;
        });
    }, [
        recipients,
        selectedCampaignCode,
        sendStatusFilter,
        deliveryCategoryFilter,
        crmMatchFilter,
        searchQuery,
        crmUserByPhone10,
        campaignTitleMap,
    ]);

    const stats = useMemo(() => {
        let delivered = 0;
        let undelivered = 0;
        let operatorRejected = 0;
        let blacklist = 0;
        let pending = 0;
        let crmMatched = 0;

        filteredRecipients.forEach((r) => {
            const cat = classifyDeliveryStatus(r.deliveryStatus, r.sendStatus);
            if (cat === 'DELIVERED') delivered++;
            else if (cat === 'UNDELIVERED') undelivered++;
            else if (cat === 'OPERATOR_REJECTED') operatorRejected++;
            else if (cat === 'BLACKLIST') blacklist++;
            else pending++;

            if (crmUserByPhone10.has(normalizeIranPhone10(r.recipientNumber))) {
                crmMatched++;
            }
        });

        const total = filteredRecipients.length;
        const deliveryRate = total > 0 ? Math.round((delivered / total) * 1000) / 10 : 0;

        return {
            total,
            delivered,
            undelivered,
            operatorRejected,
            blacklist,
            pending,
            crmMatched,
            deliveryRate,
        };
    }, [filteredRecipients, crmUserByPhone10]);

    const totalPages = Math.max(1, Math.ceil(filteredRecipients.length / ITEMS_PER_PAGE));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedRecipients = useMemo(() => {
        const start = (safePage - 1) * ITEMS_PER_PAGE;
        return filteredRecipients.slice(start, start + ITEMS_PER_PAGE);
    }, [filteredRecipients, safePage]);

    const activeCampaignInfo = useMemo(() => {
        if (!selectedCampaignCode || selectedCampaignCode === 'ALL') return null;
        return campaignMap.get(toEnglishDigitsSms(selectedCampaignCode).trim()) || null;
    }, [selectedCampaignCode, campaignMap]);

    const uniqueSendStatuses = useMemo(() => {
        const set = new Set<string>(SEND_STATUS_SUGGESTIONS);
        recipients.forEach((r) => r.sendStatus && set.add(r.sendStatus));
        return Array.from(set);
    }, [recipients]);

    const handleOpenCreate = () => {
        setEditingItem(null);
        setFormState({
            recipientNumber: '',
            sentAt: new Date().toLocaleDateString('fa-IR'),
            sendStatus: 'ارسال شده',
            deliveryStatus: 'رسیده به گوشی',
            trackingCode: `smsc_${Date.now().toString().slice(-9)}`,
            campaignCode:
                selectedCampaignCode !== 'ALL'
                    ? selectedCampaignCode
                    : campaigns[0]?.code || '',
            notes: '',
        });
        setIsFormOpen(true);
    };

    const handleOpenEdit = (item: SmsCampaignRecipientReport) => {
        setEditingItem(item);
        setFormState({
            recipientNumber: item.recipientNumber,
            sentAt: item.sentAt,
            sendStatus: item.sendStatus,
            deliveryStatus: item.deliveryStatus,
            trackingCode: item.trackingCode,
            campaignCode: item.campaignCode,
            notes: item.notes || '',
        });
        setIsFormOpen(true);
    };

    const handleSaveForm = (e: React.FormEvent) => {
        e.preventDefault();
        if (!formState.recipientNumber.trim() || normalizeIranPhone10(formState.recipientNumber).length < 7) {
            showToast('لطفاً شماره موبایل گیرنده معتبر وارد کنید.', 'error');
            return;
        }
        if (!formState.campaignCode.trim()) {
            showToast('لطفاً کمپین پیامکی یا کد اوپراتور را مشخص کنید.', 'error');
            return;
        }

        if (editingItem) {
            updateSmsRecipientReport(editingItem.id, formState);
            showToast('گزارش ارسال مخاطب با موفقیت ویرایش شد.');
        } else {
            addSmsRecipientReport(formState);
            showToast('گزارش ارسال مخاطب جدید با موفقیت ثبت شد.');
        }
        setIsFormOpen(false);
        onRefreshAll();
    };

    const handleDeleteOne = (id: string) => {
        if (confirm('آیا از حذف این رکورد ارسال مخاطب اطمینان دارید؟')) {
            deleteSmsRecipientReport(id);
            onRefreshAll();
            showToast('رکورد ارسال مخاطب حذف شد.');
        }
    };

    const handleDeleteCampaignRecipients = (code: string) => {
        if (confirm(`آیا از حذف تمامی گزارش‌های مخاطبین کمپین کد ${code} اطمینان دارید؟`)) {
            deleteSmsRecipientsByCampaign(code);
            onRefreshAll();
            showToast(`گزارش مخاطبین کمپین ${code} پاکسازی شد.`);
        }
    };

    const selectedCampaignTimeAnalysis = useMemo(() => {
        if (!selectedCampaignCode || selectedCampaignCode === 'ALL') return null;
        const normCode = toEnglishDigitsSms(selectedCampaignCode).trim();
        const codeRecipients = recipientsByCodeMap.get(normCode) || [];
        if (codeRecipients.length === 0) return null;

        const linked = campaignMap.get(normCode) || null;
        const currentComparison = linked
            ? compareCampaignAndRecipientTimes(linked, codeRecipients)
            : null;
        const timeMatchedCampaigns = findRelatedCampaignsByTime(codeRecipients, campaigns);
        return {
            codeRecipients,
            currentComparison,
            timeMatchedCampaigns,
        };
    }, [selectedCampaignCode, recipientsByCodeMap, campaignMap, campaigns]);

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const rawRows = await parseSpreadsheetFileToRows(file);
            if (detectSmsSpreadsheetKind(rawRows) === 'campaigns') {
                showToast('این فایل مربوط به خلاصه «کمپین‌های پیامکی» است؛ لطفاً از تب گزارش کمپین‌های پیامکی وارد کنید.', 'error');
                return;
            }
            const fallback = selectedCampaignCode !== 'ALL' ? selectedCampaignCode : '';
            const parsed = parseRowsToSmsRecipients(rawRows, fallback);
            if (parsed.length === 0) {
                showToast('هیچ ردیف معتبری با شماره گیرنده در فایل یافت نشد.', 'error');
                return;
            }
            const timeMatches = findRelatedCampaignsByTime(parsed, campaigns);
            setImportFileName(file.name);
            setPendingImports(parsed);
            setImportFallbackCode(fallback || timeMatches[0]?.campaign.code || campaigns[0]?.code || '');
            setImportPreviewOpen(true);
        } catch (err) {
            console.error(err);
            showToast('خطا در خواندن فایل اکسل یا CSV.', 'error');
        } finally {
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const importPreviewStats = useMemo(() => {
        const normalized = pendingImports.map((r) => ({
            ...r,
            campaignCode: r.campaignCode || importFallbackCode,
        }));
        const byCode = computeDeliveryBreakdownByCampaign(
            normalized.map((item, idx) => ({ ...item, id: String(idx) }))
        );
        const rowsByCode = new Map<string, Array<Omit<SmsCampaignRecipientReport, 'id'>>>();
        normalized.forEach((item) => {
            const code = toEnglishDigitsSms(item.campaignCode || '').trim() || 'بدون_کد';
            const arr = rowsByCode.get(code) || [];
            arr.push(item);
            rowsByCode.set(code, arr);
        });
        const missingCodeCount = pendingImports.filter((r) => !r.campaignCode).length;
        return { byCode: Array.from(byCode.values()), rowsByCode, missingCodeCount };
    }, [pendingImports, importFallbackCode]);

    const handleConfirmImport = () => {
        const prepared = pendingImports.map((r) => ({
            ...r,
            campaignCode: toEnglishDigitsSms(r.campaignCode || importFallbackCode).trim(),
        }));
        const res = bulkUpsertSmsRecipientReports(prepared);

        if (autoSyncCampaignAfterImport) {
            const touchedCodes = new Set(prepared.map((p) => p.campaignCode).filter(Boolean));
            touchedCodes.forEach((code) => syncCampaignFromRecipientLogs(code));
        }

        setImportPreviewOpen(false);
        setPendingImports([]);
        onRefreshAll();
        showToast(
            `${res.added.toLocaleString('fa-IR')} رکورد جدید افزوده و ${res.updated.toLocaleString('fa-IR')} رکورد به‌روزرسانی شد.`
        );
    };

    const handleSyncCampaign = (code: string) => {
        const synced = syncCampaignFromRecipientLogs(code);
        if (synced) {
            onRefreshAll();
            showToast(`اطلاعات کمپین «${synced.title}» (${synced.code}) با آمار مخاطبین همگام‌سازی شد.`);
        }
    };

    const handleReassignCode = (fromCode: string, toCode: string, targetTitle?: string) => {
        const changed = reassignRecipientsCampaignCode(fromCode, toCode);
        if (changed > 0) {
            onSelectCampaignCode(toCode);
            onRefreshAll();
            showToast(
                `${changed.toLocaleString('fa-IR')} ردیف مخاطب بر اساس تطابق زمان ارسال به کمپین «${targetTitle || toCode}» متصل شد.`
            );
        }
    };

    const getDeliveryBadgeStyle = (deliveryStatus: string, sendStatus: string) => {
        const cat = classifyDeliveryStatus(deliveryStatus, sendStatus);
        if (cat === 'DELIVERED') {
            return 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
        }
        if (cat === 'OPERATOR_REJECTED') {
            return 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
        }
        if (cat === 'UNDELIVERED' || cat === 'BLACKLIST') {
            return 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
        }
        return 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    };

    return (
        <div className="space-y-5">
            {/* Toolbar & Filters */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2 flex-wrap">
                            <Users className="w-5 h-5 text-indigo-500" />
                            <span>گزارش ارسال به مخاطبین کمپین‌های پیامکی</span>
                            <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                    isLoadingCrmUsers
                                        ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                        : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                }`}
                            >
                                <UserCheck className="w-3 h-3" />
                                <span>
                                    {isLoadingCrmUsers
                                        ? 'در حال بارگذاری تمام مخاطبین CRM...'
                                        : `تطبیق با کل CRM (${crmUsers.length.toLocaleString('fa-IR')} مخاطب)`}
                                </span>
                                {onReloadCrmUsers && (
                                    <button
                                        type="button"
                                        onClick={onReloadCrmUsers}
                                        disabled={isLoadingCrmUsers}
                                        title="به‌روزرسانی لیست کامل مخاطبین CRM"
                                        className="hover:opacity-75 disabled:opacity-40"
                                    >
                                        <RefreshCw className={`w-3 h-3 ${isLoadingCrmUsers ? 'animate-spin' : ''}`} />
                                    </button>
                                )}
                            </span>
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            ثبت، جستجو و تحلیل وضعیت تحویل با تشخیص خودکار ارتباط کمپین از روی زمان ارسال و تطبیق کامل با تمام مخاطبین CRM.
                        </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <input
                            type="file"
                            ref={fileInputRef}
                            onChange={handleFileSelect}
                            accept=".xlsx,.xls,.csv,.txt"
                            className="hidden"
                        />
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-3.5 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-xs font-bold hover:bg-sky-100 transition flex items-center gap-1.5"
                        >
                            <Upload className="w-4 h-4" />
                            <span>درون‌ریزی اکسل / CSV</span>
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                exportSmsRecipientsToExcel(
                                    filteredRecipients,
                                    campaignTitleMap,
                                    selectedCampaignCode !== 'ALL'
                                        ? `sms_recipients_${selectedCampaignCode}`
                                        : 'sms_recipients_all'
                                )
                            }
                            disabled={filteredRecipients.length === 0}
                            className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold hover:bg-emerald-100 transition flex items-center gap-1.5 disabled:opacity-50"
                        >
                            <FileSpreadsheet className="w-4 h-4" />
                            <span>خروجی اکسل</span>
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                exportSmsRecipientsToCsv(
                                    filteredRecipients,
                                    selectedCampaignCode !== 'ALL'
                                        ? `sms_recipients_${selectedCampaignCode}`
                                        : 'sms_recipients_all'
                                )
                            }
                            disabled={filteredRecipients.length === 0}
                            className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold hover:bg-slate-200 transition flex items-center gap-1.5 disabled:opacity-50"
                        >
                            <Download className="w-4 h-4" />
                            <span>خروجی CSV</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleOpenCreate}
                            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition flex items-center gap-1.5 shadow-md shadow-indigo-500/20"
                        >
                            <Plus className="w-4 h-4" />
                            <span>درج گزارش مخاطب</span>
                        </button>
                    </div>
                </div>

                {/* Filter Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="relative lg:col-span-2">
                        <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setCurrentPage(1);
                            }}
                            placeholder="جستجوی شماره موبایل، کد پیگیری smsc، کد کمپین یا نام مشتری..."
                            className="w-full pr-9 pl-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs outline-none focus:ring-2 focus:ring-indigo-500 dark:text-white"
                        />
                    </div>

                    <select
                        value={selectedCampaignCode}
                        onChange={(e) => {
                            onSelectCampaignCode(e.target.value);
                            setCurrentPage(1);
                        }}
                        className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none dark:text-white"
                    >
                        <option value="ALL">همه کمپین‌ها ({recipients.length.toLocaleString('fa-IR')})</option>
                        {campaigns.map((c) => (
                            <option key={c.code} value={c.code}>
                                {c.title} (کد: {c.code})
                            </option>
                        ))}
                        {unmatchedCampaignCodes.map((code) => (
                            <option key={`unmatched_${code}`} value={code}>
                                کد اوپراتور: {code} (ثبت‌نشده در کمپین‌ها)
                            </option>
                        ))}
                    </select>

                    <select
                        value={deliveryCategoryFilter}
                        onChange={(e) => {
                            setDeliveryCategoryFilter(e.target.value);
                            setCurrentPage(1);
                        }}
                        className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none dark:text-white"
                    >
                        <option value="ALL">همه وضعیت‌های تحویل</option>
                        <option value="DELIVERED">رسیده به گوشی</option>
                        <option value="UNDELIVERED">نرسیده به گوشی / ناموفق</option>
                        <option value="OPERATOR_REJECTED">عدم پذیرش اپراتور</option>
                        <option value="BLACKLIST">بلک‌لیست / لغو۱۱</option>
                        <option value="PENDING">در انتظار / نامشخص</option>
                    </select>

                    <div className="flex gap-2">
                        <select
                            value={sendStatusFilter}
                            onChange={(e) => {
                                setSendStatusFilter(e.target.value);
                                setCurrentPage(1);
                            }}
                            className="w-1/2 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none dark:text-white"
                        >
                            <option value="ALL">همه وضعیت ارسال</option>
                            {uniqueSendStatuses.map((s) => (
                                <option key={s} value={s}>
                                    {s}
                                </option>
                            ))}
                        </select>
                        <select
                            value={crmMatchFilter}
                            onChange={(e) => {
                                setCrmMatchFilter(e.target.value as any);
                                setCurrentPage(1);
                            }}
                            className="w-1/2 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none dark:text-white"
                        >
                            <option value="ALL">همه مخاطبین</option>
                            <option value="MATCHED">موجود در CRM</option>
                            <option value="UNMATCHED">خارج از CRM</option>
                        </select>
                    </div>
                </div>
            </div>

            {/* Unmatched campaign codes banner (with time-based auto-matching!) */}
            {unmatchedCampaignCodes.length > 0 && (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 space-y-2.5 text-xs">
                    <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200 font-bold">
                        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
                        <span>
                            کدهای زیر در جدول کمپین‌های پیامکی پیدا نشدند — مقایسه خودکار بر اساس زمان ارسال:
                        </span>
                    </div>
                    <div className="space-y-2">
                        {unmatchedCampaignCodes.map((code) => {
                            const codeRows = recipientsByCodeMap.get(code) || [];
                            const timeMatches = findRelatedCampaignsByTime(codeRows, campaigns);
                            const bestMatch = timeMatches[0];
                            return (
                                <div
                                    key={code}
                                    className="p-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-amber-200/80 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-2"
                                >
                                    <div className="space-y-0.5">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="font-mono font-bold text-amber-800 dark:text-amber-300">
                                                کد {code}
                                            </span>
                                            <span className="text-[11px] text-slate-500">
                                                ({codeRows.length.toLocaleString('fa-IR')} مخاطب)
                                            </span>
                                        </div>
                                        {bestMatch ? (
                                            <p className="text-[11px] font-bold text-sky-700 dark:text-sky-300">
                                                مرتبط بر اساس زمان ارسال با کمپین «{bestMatch.campaign.title}» (کد: {bestMatch.campaign.code}) — اختلاف: {formatMinutesDeltaFa(bestMatch.diffMinutes)}
                                            </p>
                                        ) : (
                                            <p className="text-[11px] text-slate-500">
                                                کمپین هم‌زمانی برای این تاریخ و ساعت در لیست کمپین‌ها یافت نشد.
                                            </p>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {bestMatch && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    handleReassignCode(code, bestMatch.campaign.code, bestMatch.campaign.title)
                                                }
                                                className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-[11px] flex items-center gap-1 transition"
                                            >
                                                <Clock className="w-3.5 h-3.5" />
                                                <span>اتصال به «{bestMatch.campaign.title}»</span>
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => handleSyncCampaign(code)}
                                            className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] flex items-center gap-1 transition"
                                        >
                                            <Link2 className="w-3.5 h-3.5" />
                                            <span>ثبت کمپین جدید ({code})</span>
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Selected Campaign Integrated Banner */}
            {selectedCampaignCode !== 'ALL' && (
                <div className="bg-gradient-to-l from-indigo-50 to-sky-50 dark:from-indigo-950/40 dark:to-sky-950/30 border border-indigo-200/80 dark:border-indigo-800/70 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="space-y-1 max-w-2xl">
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-2.5 py-0.5 rounded-lg bg-indigo-600 text-white text-[11px] font-mono font-bold">
                                    کد کمپین: {selectedCampaignCode}
                                </span>
                                <h4 className="text-sm font-black text-slate-800 dark:text-white">
                                    {activeCampaignInfo ? activeCampaignInfo.title : 'کمپین بدون عنوان'}
                                </h4>
                                {activeCampaignInfo?.sentTime && (
                                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                        زمان ارسال کمپین: {activeCampaignInfo.sentTime}
                                    </span>
                                )}
                            </div>
                            {activeCampaignInfo?.messageText && (
                                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                    <MessageSquare className="w-3.5 h-3.5 inline ml-1 text-indigo-500" />
                                    {activeCampaignInfo.messageText}
                                </p>
                            )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <button
                                type="button"
                                onClick={() => handleSyncCampaign(selectedCampaignCode)}
                                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-50 transition flex items-center gap-1.5"
                            >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>همگام‌سازی آمار با کمپین</span>
                            </button>
                            {filteredRecipients.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => handleDeleteCampaignRecipients(selectedCampaignCode)}
                                    className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-300 text-xs font-bold hover:bg-rose-100 transition flex items-center gap-1.5"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>پاکسازی مخاطبین این کمپین</span>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Time-correlation diagnostic bar */}
                    {selectedCampaignTimeAnalysis?.currentComparison && (
                        <div
                            className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                                selectedCampaignTimeAnalysis.currentComparison.isRelated
                                    ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                                    : selectedCampaignTimeAnalysis.currentComparison.status === 'MISMATCH'
                                      ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                        >
                            <div className="flex items-center gap-2 font-bold">
                                {selectedCampaignTimeAnalysis.currentComparison.isRelated ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                ) : selectedCampaignTimeAnalysis.currentComparison.status === 'MISMATCH' ? (
                                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                                ) : (
                                    <Clock className="w-4 h-4 text-slate-500 shrink-0" />
                                )}
                                <span>{selectedCampaignTimeAnalysis.currentComparison.summaryFa}</span>
                            </div>

                            {selectedCampaignTimeAnalysis.currentComparison.status === 'MISMATCH' &&
                                selectedCampaignTimeAnalysis.timeMatchedCampaigns.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const best = selectedCampaignTimeAnalysis.timeMatchedCampaigns[0].campaign;
                                            handleReassignCode(selectedCampaignCode, best.code, best.title);
                                        }}
                                        className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] flex items-center gap-1 transition"
                                    >
                                        <Link2 className="w-3.5 h-3.5" />
                                        <span>
                                            اتصال به کمپین هم‌زمان: «
                                            {selectedCampaignTimeAnalysis.timeMatchedCampaigns[0].campaign.title}» (
                                            {selectedCampaignTimeAnalysis.timeMatchedCampaigns[0].campaign.code})
                                        </span>
                                    </button>
                                )}
                        </div>
                    )}
                </div>
            )}

            {/* KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                    <span className="text-[11px] font-bold text-slate-400 block">کل گیرندگان فیلترشده</span>
                    <span className="text-lg font-black text-slate-800 dark:text-white font-mono mt-1 block">
                        {stats.total.toLocaleString('fa-IR')}
                    </span>
                </div>
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                    <span className="text-[11px] font-bold text-slate-400 block">رسیده به گوشی</span>
                    <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono">
                            {stats.delivered.toLocaleString('fa-IR')}
                        </span>
                        <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded-md">
                            {stats.deliveryRate.toLocaleString('fa-IR')}٪
                        </span>
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                    <span className="text-[11px] font-bold text-slate-400 block">نرسیده به گوشی</span>
                    <span className="text-lg font-black text-rose-600 dark:text-rose-400 font-mono mt-1 block">
                        {(stats.undelivered + stats.blacklist).toLocaleString('fa-IR')}
                    </span>
                </div>
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                    <span className="text-[11px] font-bold text-slate-400 block">عدم پذیرش اپراتور</span>
                    <span className="text-lg font-black text-amber-600 dark:text-amber-400 font-mono mt-1 block">
                        {stats.operatorRejected.toLocaleString('fa-IR')}
                    </span>
                </div>
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                    <span className="text-[11px] font-bold text-slate-400 block">تطبیق با سرنخ CRM</span>
                    <span className="text-lg font-black text-indigo-600 dark:text-indigo-400 font-mono mt-1 block">
                        {stats.crmMatched.toLocaleString('fa-IR')} مشتری
                    </span>
                </div>
            </div>

            {/* Table */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-850 text-slate-500 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800">
                            <tr>
                                <th className="p-3.5">شماره گیرنده</th>
                                <th className="p-3.5">تطبیق CRM</th>
                                <th className="p-3.5">کمپین متصل (کد اوپراتور)</th>
                                <th className="p-3.5">تاریخ و ساعت</th>
                                <th className="p-3.5">وضعیت ارسال</th>
                                <th className="p-3.5">وضعیت تحویل</th>
                                <th className="p-3.5">کد ارسال (SMSC)</th>
                                <th className="p-3.5 text-center">عملیات</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                            {paginatedRecipients.length > 0 ? (
                                paginatedRecipients.map((item) => {
                                    const codeNorm = toEnglishDigitsSms(item.campaignCode).trim();
                                    const matchedCampaign = campaignMap.get(codeNorm);
                                    const crmLead = crmUserByPhone10.get(normalizeIranPhone10(item.recipientNumber));
                                    const rowTimeComp = matchedCampaign
                                        ? compareCampaignAndRecipientTimes(matchedCampaign, [item])
                                        : null;

                                    return (
                                        <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-850/50 transition">
                                            <td className="p-3.5 font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                                                <div className="text-right">{item.recipientNumber}</div>
                                            </td>
                                            <td className="p-3.5">
                                                {crmLead ? (
                                                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-bold text-[11px]">
                                                        <UserCheck className="w-3.5 h-3.5 shrink-0" />
                                                        <span>{crmLead.FullName || 'مشتری CRM'}</span>
                                                        {crmLead.leadStatus && (
                                                            <span className="text-[10px] opacity-80">({crmLead.leadStatus})</span>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-[11px] text-slate-400">غیرموجود در CRM</span>
                                                )}
                                            </td>
                                            <td className="p-3.5">
                                                <div className="flex flex-col items-start gap-1">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        <button
                                                            type="button"
                                                            onClick={() => onSelectCampaignCode(codeNorm || 'ALL')}
                                                            className="font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                                        >
                                                            {item.campaignCode || '-'}
                                                        </button>
                                                        {matchedCampaign ? (
                                                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                                                                {matchedCampaign.title}
                                                            </span>
                                                        ) : item.campaignCode ? (
                                                            <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold">
                                                                (ثبت‌نشده)
                                                            </span>
                                                        ) : null}
                                                    </div>
                                                    {rowTimeComp && rowTimeComp.status !== 'UNKNOWN' && (
                                                        <span
                                                            title={rowTimeComp.summaryFa}
                                                            className={`inline-flex items-center gap-1 text-[10px] font-bold ${
                                                                rowTimeComp.isRelated
                                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                                    : 'text-rose-600 dark:text-rose-400'
                                                            }`}
                                                        >
                                                            {rowTimeComp.isRelated ? (
                                                                <Clock className="w-3 h-3" />
                                                            ) : (
                                                                <AlertTriangle className="w-3 h-3" />
                                                            )}
                                                            <span>
                                                                {rowTimeComp.isRelated
                                                                    ? 'تطابق زمان ارسال'
                                                                    : `اختلاف زمانی (${formatMinutesDeltaFa(rowTimeComp.avgDiffMinutes || 0)})`}
                                                            </span>
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td className="p-3.5 font-mono text-[11px] text-slate-500">
                                                {item.sentAt || '-'}
                                            </td>
                                            <td className="p-3.5">
                                                <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[11px]">
                                                    {item.sendStatus}
                                                </span>
                                            </td>
                                            <td className="p-3.5">
                                                <span
                                                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${getDeliveryBadgeStyle(
                                                        item.deliveryStatus,
                                                        item.sendStatus
                                                    )}`}
                                                >
                                                    {classifyDeliveryStatus(item.deliveryStatus, item.sendStatus) === 'DELIVERED' ? (
                                                        <CheckCircle2 className="w-3 h-3" />
                                                    ) : classifyDeliveryStatus(item.deliveryStatus, item.sendStatus) ===
                                                      'OPERATOR_REJECTED' ? (
                                                        <AlertTriangle className="w-3 h-3" />
                                                    ) : classifyDeliveryStatus(item.deliveryStatus, item.sendStatus) === 'PENDING' ? (
                                                        <Clock className="w-3 h-3" />
                                                    ) : (
                                                        <XCircle className="w-3 h-3" />
                                                    )}
                                                    {item.deliveryStatus}
                                                </span>
                                            </td>
                                            <td className="p-3.5 font-mono text-[11px] text-slate-500">
                                                {item.trackingCode || '-'}
                                            </td>
                                            <td className="p-3.5 text-center">
                                                <div className="flex items-center justify-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenEdit(item)}
                                                        className="p-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-600 hover:bg-sky-100 transition"
                                                        title="ویرایش"
                                                    >
                                                        <Edit2 className="w-3.5 h-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteOne(item.id)}
                                                        className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 hover:bg-rose-100 transition"
                                                        title="حذف"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            ) : (
                                <tr>
                                    <td colSpan={8} className="p-10 text-center text-slate-400 space-y-2">
                                        <p className="font-bold text-slate-500 dark:text-slate-300">
                                            هنوز گزارش ارسال به مخاطبی برای این فیلتر ثبت نشده است.
                                        </p>
                                        <p className="text-[11px]">
                                            می‌توانید از دکمه «درون‌ریزی اکسل / CSV» برای بارگذاری خروجی پنل پیامک (با ستون‌های شماره گیرنده، تاریخ و ساعت، وضعیت ارسال، وضعیت تحویل، کد ارسال، کد اوپراتور) یا «درج گزارش مخاطب» استفاده کنید.
                                        </p>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                    <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900 text-xs">
                        <span className="text-slate-500 font-bold">
                            نمایش {((safePage - 1) * ITEMS_PER_PAGE + 1).toLocaleString('fa-IR')} تا{' '}
                            {Math.min(safePage * ITEMS_PER_PAGE, filteredRecipients.length).toLocaleString('fa-IR')} از{' '}
                            {filteredRecipients.length.toLocaleString('fa-IR')} رکورد
                        </span>
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                disabled={safePage <= 1}
                                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40"
                            >
                                <ChevronRight className="w-4 h-4" />
                            </button>
                            <span className="px-2 font-mono font-bold">
                                {safePage.toLocaleString('fa-IR')} / {totalPages.toLocaleString('fa-IR')}
                            </span>
                            <button
                                type="button"
                                disabled={safePage >= totalPages}
                                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40"
                            >
                                <ChevronLeft className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Single Create / Edit Recipient Modal */}
            {isFormOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                            <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                                <Users className="w-4.5 h-4.5 text-indigo-500" />
                                <span>{editingItem ? 'ویرایش گزارش ارسال به مخاطب' : 'درج گزارش ارسال به مخاطب'}</span>
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsFormOpen(false)}
                                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <form onSubmit={handleSaveForm} className="p-6 space-y-4 overflow-y-auto text-xs">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                                        انتخاب کمپین پیامکی / کد اوپراتور <span className="text-rose-500">*</span>
                                    </label>
                                    <select
                                        value={
                                            campaignMap.has(toEnglishDigitsSms(formState.campaignCode).trim())
                                                ? toEnglishDigitsSms(formState.campaignCode).trim()
                                                : '__CUSTOM__'
                                        }
                                        onChange={(e) => {
                                            if (e.target.value !== '__CUSTOM__') {
                                                setFormState({ ...formState, campaignCode: e.target.value });
                                            }
                                        }}
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold outline-none dark:text-white"
                                    >
                                        {campaigns.map((c) => (
                                            <option key={c.code} value={c.code}>
                                                {c.title} ({c.code})
                                            </option>
                                        ))}
                                        <option value="__CUSTOM__">ورود دستی کد کمپین / اوپراتور</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                                        کد اوپراتور / کد کمپین <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={formState.campaignCode}
                                        onChange={(e) => setFormState({ ...formState, campaignCode: e.target.value })}
                                        placeholder="مثال: 7166729"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono font-bold outline-none dark:text-white"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                                        شماره گیرنده <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        dir="ltr"
                                        value={formState.recipientNumber}
                                        onChange={(e) => setFormState({ ...formState, recipientNumber: e.target.value })}
                                        placeholder="09164927815"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono font-bold text-right outline-none dark:text-white"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                                        تاریخ و ساعت ارسال
                                    </label>
                                    <input
                                        type="text"
                                        value={formState.sentAt}
                                        onChange={(e) => setFormState({ ...formState, sentAt: e.target.value })}
                                        placeholder="۱۴۰۵/۰۸/۲۷ ۱۱:۰۴"
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono outline-none dark:text-white"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">وضعیت ارسال</label>
                                    <input
                                        type="text"
                                        list="sms-send-status-list"
                                        value={formState.sendStatus}
                                        onChange={(e) => setFormState({ ...formState, sendStatus: e.target.value })}
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold outline-none dark:text-white"
                                    />
                                    <datalist id="sms-send-status-list">
                                        {SEND_STATUS_SUGGESTIONS.map((s) => (
                                            <option key={s} value={s} />
                                        ))}
                                    </datalist>
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">وضعیت تحویل</label>
                                    <input
                                        type="text"
                                        list="sms-delivery-status-list"
                                        value={formState.deliveryStatus}
                                        onChange={(e) => setFormState({ ...formState, deliveryStatus: e.target.value })}
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold outline-none dark:text-white"
                                    />
                                    <datalist id="sms-delivery-status-list">
                                        {DELIVERY_STATUS_SUGGESTIONS.map((s) => (
                                            <option key={s} value={s} />
                                        ))}
                                    </datalist>
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">کد ارسال / پیگیری (SMSC)</label>
                                <input
                                    type="text"
                                    value={formState.trackingCode}
                                    onChange={(e) => setFormState({ ...formState, trackingCode: e.target.value })}
                                    placeholder="smsc_753814237"
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono outline-none dark:text-white"
                                />
                            </div>

                            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setIsFormOpen(false)}
                                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                                >
                                    انصراف
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold hover:bg-indigo-700 transition shadow-md shadow-indigo-500/20"
                                >
                                    {editingItem ? 'ذخیره تغییرات' : 'ثبت گزارش'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Import Preview Modal */}
            {importPreviewOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                                    <FileSpreadsheet className="w-4.5 h-4.5 text-sky-500" />
                                    <span>پیش‌نمایش درون‌ریزی گزارش ارسال به مخاطبین</span>
                                </h3>
                                <p className="text-[11px] text-slate-400 mt-0.5 font-mono">{importFileName}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setImportPreviewOpen(false)}
                                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-6 space-y-4 overflow-y-auto text-xs">
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                <div className="bg-slate-50 dark:bg-slate-850 p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800">
                                    <span className="text-[10px] text-slate-400 block">تعداد کل ردیف‌های شناسایی‌شده</span>
                                    <span className="text-base font-black font-mono text-slate-800 dark:text-white">
                                        {pendingImports.length.toLocaleString('fa-IR')}
                                    </span>
                                </div>
                                <div className="bg-slate-50 dark:bg-slate-850 p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800">
                                    <span className="text-[10px] text-slate-400 block">تعداد کمپین‌های شناسایی‌شده</span>
                                    <span className="text-base font-black font-mono text-indigo-600 dark:text-indigo-400">
                                        {importPreviewStats.byCode.length.toLocaleString('fa-IR')}
                                    </span>
                                </div>
                                <div className="bg-slate-50 dark:bg-slate-850 p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 col-span-2 sm:col-span-1">
                                    <span className="text-[10px] text-slate-400 block">ردیف‌های بدون کد اوپراتور</span>
                                    <span className="text-base font-black font-mono text-amber-600 dark:text-amber-400">
                                        {importPreviewStats.missingCodeCount.toLocaleString('fa-IR')}
                                    </span>
                                </div>
                            </div>

                            {/* Breakdown per detected campaign with sent-time verification */}
                            <div className="space-y-2">
                                <span className="font-bold text-slate-600 dark:text-slate-300 block">
                                    اتصال خودکار و بررسی ارتباط زمانی با کمپین‌های پیامکی:
                                </span>
                                <div className="space-y-2">
                                    {importPreviewStats.byCode.map((b) => {
                                        const linkedCampaign = campaignMap.get(b.campaignCode);
                                        const groupRows = importPreviewStats.rowsByCode.get(b.campaignCode) || [];
                                        const timeComp = linkedCampaign
                                            ? compareCampaignAndRecipientTimes(linkedCampaign, groupRows)
                                            : null;
                                        const timeCandidates = findRelatedCampaignsByTime(groupRows, campaigns);
                                        const bestTimeMatch = timeCandidates[0];

                                        return (
                                            <div
                                                key={b.campaignCode}
                                                className={`p-3 rounded-xl border space-y-2 ${
                                                    timeComp?.status === 'MISMATCH'
                                                        ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
                                                        : 'bg-indigo-50/60 dark:bg-indigo-950/30 border-indigo-200/70 dark:border-indigo-800/60'
                                                }`}
                                            >
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 px-2 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-800">
                                                            {b.campaignCode}
                                                        </span>
                                                        <span className="font-bold text-slate-800 dark:text-white">
                                                            {linkedCampaign
                                                                ? `متصل به: ${linkedCampaign.title}`
                                                                : 'کمپین جدید (یا بدون کد ثبت‌شده)'}
                                                        </span>
                                                    </div>
                                                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                                        {b.total.toLocaleString('fa-IR')} مخاطب • {b.delivered.toLocaleString('fa-IR')} رسیده ({b.deliveryRate.toLocaleString('fa-IR')}٪)
                                                    </span>
                                                </div>

                                                {timeComp && (
                                                    <div
                                                        className={`text-[11px] font-bold flex items-center gap-1.5 ${
                                                            timeComp.isRelated
                                                                ? 'text-emerald-700 dark:text-emerald-300'
                                                                : timeComp.status === 'MISMATCH'
                                                                  ? 'text-rose-700 dark:text-rose-300'
                                                                  : 'text-slate-500'
                                                        }`}
                                                    >
                                                        {timeComp.isRelated ? (
                                                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                                        ) : timeComp.status === 'MISMATCH' ? (
                                                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                                        ) : (
                                                            <Clock className="w-3.5 h-3.5 shrink-0" />
                                                        )}
                                                        <span>{timeComp.summaryFa}</span>
                                                    </div>
                                                )}

                                                {bestTimeMatch &&
                                                    (!linkedCampaign || timeComp?.status === 'MISMATCH') && (
                                                        <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                                            <span className="font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1">
                                                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                                                پیشنهاد مرتبط بر اساس زمان ارسال: «{bestTimeMatch.campaign.title}» (کد:{' '}
                                                                {bestTimeMatch.campaign.code})
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    const targetCode = bestTimeMatch.campaign.code;
                                                                    const fallbackNorm = toEnglishDigitsSms(importFallbackCode).trim() || 'بدون_کد';
                                                                    setPendingImports((prev) =>
                                                                        prev.map((row) =>
                                                                            (toEnglishDigitsSms(row.campaignCode).trim() ||
                                                                                fallbackNorm) === b.campaignCode
                                                                                ? { ...row, campaignCode: targetCode }
                                                                                : row
                                                                        )
                                                                    );
                                                                    if (b.campaignCode === fallbackNorm) {
                                                                        setImportFallbackCode(targetCode);
                                                                    }
                                                                }}
                                                                className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold transition"
                                                            >
                                                                اتصال این ردیف‌ها به کد {bestTimeMatch.campaign.code}
                                                            </button>
                                                        </div>
                                                    )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {importPreviewStats.missingCodeCount > 0 && (
                                <div>
                                    <label className="block font-bold text-slate-600 dark:text-slate-400 mb-1">
                                        انتخاب کمپین پیش‌فرض برای ردیف‌های فاقد کد اوپراتور
                                    </label>
                                    <select
                                        value={importFallbackCode}
                                        onChange={(e) => setImportFallbackCode(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold outline-none dark:text-white"
                                    >
                                        <option value="">-- بدون انتخاب --</option>
                                        {campaigns.map((c) => (
                                            <option key={c.code} value={c.code}>
                                                {c.title} (کد: {c.code})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <label className="flex items-center gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={autoSyncCampaignAfterImport}
                                    onChange={(e) => setAutoSyncCampaignAfterImport(e.target.checked)}
                                    className="rounded text-indigo-600"
                                />
                                <span className="font-bold text-slate-700 dark:text-slate-200">
                                    همگام‌سازی خودکار با جدول کمپین‌های پیامکی (ثبت کمپین در صورت نبود و به‌روزرسانی آمار ارسال)
                                </span>
                            </label>

                            {/* First 5 rows sample */}
                            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                                <div className="bg-slate-50 dark:bg-slate-850 px-3 py-2 font-bold text-[11px] text-slate-500">
                                    نمونه ۵ ردیف اول فایل:
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-right text-[11px]">
                                        <thead className="border-b border-slate-100 dark:border-slate-800 text-slate-400">
                                            <tr>
                                                <th className="p-2">شماره گیرنده</th>
                                                <th className="p-2">تاریخ</th>
                                                <th className="p-2">ارسال</th>
                                                <th className="p-2">تحویل</th>
                                                <th className="p-2">کد ارسال</th>
                                                <th className="p-2">کد اوپراتور</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                            {pendingImports.slice(0, 5).map((row, idx) => (
                                                <tr key={idx}>
                                                    <td className="p-2 font-mono">{row.recipientNumber}</td>
                                                    <td className="p-2 font-mono">{row.sentAt}</td>
                                                    <td className="p-2">{row.sendStatus}</td>
                                                    <td className="p-2 font-bold">{row.deliveryStatus}</td>
                                                    <td className="p-2 font-mono">{row.trackingCode}</td>
                                                    <td className="p-2 font-mono font-bold text-indigo-600">
                                                        {row.campaignCode || importFallbackCode || '-'}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>

                        <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2.5 bg-slate-50/50 dark:bg-slate-900">
                            <button
                                type="button"
                                onClick={() => setImportPreviewOpen(false)}
                                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold"
                            >
                                انصراف
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmImport}
                                className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition shadow-md shadow-indigo-500/20"
                            >
                                تایید و درون‌ریزی {pendingImports.length.toLocaleString('fa-IR')} رکورد
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

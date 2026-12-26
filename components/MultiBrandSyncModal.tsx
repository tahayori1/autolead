import React, { useMemo, useState } from 'react';
import {
    buildCarPayloadFromMultiBrand,
    toMultiBrandProduct,
} from '../data/multiBrandCarCatalog';
import {
    findBamaReviewForCar,
    getAllBamaCarReviews,
    getBamaSyncMeta,
    getBrandGroupPersianLabel,
    getCategoryPersianLabel,
    mapImagesToCarSlots,
    refreshBamaReviewLive,
} from '../utils/bamaReviews';
import type { BamaCarReviewRecord } from '../data/bamaReviewsCatalog';
import { findKermanMotorProduct } from '../utils/kermanMotorResources';
import { createCar, updateCar } from '../services/api';
import type { Car } from '../types';
import {
    AlertCircle,
    CheckCircle2,
    Download,
    ExternalLink,
    Image as ImageIcon,
    MessageSquare,
    RefreshCw,
    Search,
    Star,
    X,
} from 'lucide-react';

export type SyncSourceKey = 'SAIPA' | 'IKCO' | 'BAHMAN' | 'BAMA';

interface MultiBrandSyncModalProps {
    isOpen: boolean;
    existingCars: Car[];
    initialSource?: SyncSourceKey;
    onClose: () => void;
    onSyncComplete: (summary: { created: number; updated: number; failed: number }) => void;
}

type SyncTab = 'brands' | 'bama';
type BrandFilter =
    | 'ALL'
    | 'SAIPA_PRODUCING'
    | 'SAIPA_IMPORTED'
    | 'IKCO'
    | 'BAHMAN'
    | 'BAMA'
    | 'KMC_JAC';

const SOURCE_META: Record<
    SyncSourceKey,
    { title: string; badge: string; accent: string; btn: string }
> = {
    SAIPA: {
        title: 'همگام‌سازی محصولات سایپا (تولیدی و وارداتی)',
        badge: 'سایپا',
        accent: 'from-sky-50 to-white dark:from-slate-800 dark:to-slate-900',
        btn: 'bg-sky-600 hover:bg-sky-700',
    },
    IKCO: {
        title: 'همگام‌سازی محصولات ایران‌خودرو',
        badge: 'ایران‌خودرو',
        accent: 'from-blue-50 to-white dark:from-slate-800 dark:to-slate-900',
        btn: 'bg-blue-600 hover:bg-blue-700',
    },
    BAHMAN: {
        title: 'همگام‌سازی محصولات بهمن‌موتور',
        badge: 'بهمن‌موتور',
        accent: 'from-violet-50 to-white dark:from-slate-800 dark:to-slate-900',
        btn: 'bg-violet-600 hover:bg-violet-700',
    },
    BAMA: {
        title: 'همگام‌سازی مشخصات، نظرات و تصاویر از باما',
        badge: 'باما',
        accent: 'from-amber-50 to-white dark:from-slate-800 dark:to-slate-900',
        btn: 'bg-amber-600 hover:bg-amber-700',
    },
};

const MultiBrandSyncModal: React.FC<MultiBrandSyncModalProps> = ({
    isOpen,
    existingCars,
    initialSource,
    onClose,
    onSyncComplete,
}) => {
    const [activeSource, setActiveSource] = useState<SyncSourceKey>(initialSource || 'SAIPA');
    const [activeTab, setActiveTab] = useState<SyncTab>(initialSource === 'BAMA' ? 'bama' : 'brands');
    const [mode, setMode] = useState<'fill-empty' | 'overwrite'>('fill-empty');
    const [syncSpecs, setSyncSpecs] = useState(true);
    const [syncFeatures, setSyncFeatures] = useState(true);
    const [syncImages, setSyncImages] = useState(true);
    const [brandFilter, setBrandFilter] = useState<BrandFilter>('ALL');
    const [searchQuery, setSearchQuery] = useState('');
    const [dataVersion, setDataVersion] = useState(0);

    const [isSyncing, setIsSyncing] = useState(false);
    const [refreshingSlug, setRefreshingSlug] = useState<string | null>(null);
    const [liveRefreshMsg, setLiveRefreshMsg] = useState<string | null>(null);
    const [progress, setProgress] = useState<{ current: number; total: number; label: string }>({
        current: 0,
        total: 0,
        label: '',
    });
    const [errorList, setErrorList] = useState<string[]>([]);
    const [doneSummary, setDoneSummary] = useState<{
        created: number;
        updated: number;
        failed: number;
    } | null>(null);

    const [selectedSlugs, setSelectedSlugs] = useState<Record<string, boolean>>({});

    const allRecords = useMemo(() => {
        void dataVersion;
        return getAllBamaCarReviews();
    }, [dataVersion]);

    const syncMeta = useMemo(() => {
        void dataVersion;
        return getBamaSyncMeta();
    }, [dataVersion]);

    React.useEffect(() => {
        if (!isOpen) return;
        const src: SyncSourceKey = initialSource || 'SAIPA';
        setActiveSource(src);
        setActiveTab(src === 'BAMA' ? 'bama' : 'brands');
        setBrandFilter('ALL');
        setSearchQuery('');
        setDoneSummary(null);
        setErrorList([]);
        setLiveRefreshMsg(null);
        const init: Record<string, boolean> = {};
        getAllBamaCarReviews().forEach((r) => {
            if (src === 'SAIPA') init[r.slug] = r.brandGroup === 'SAIPA';
            else if (src === 'IKCO') init[r.slug] = r.brandGroup === 'IKCO';
            else if (src === 'BAHMAN') init[r.slug] = r.brandGroup === 'BAHMAN';
            else init[r.slug] = r.brandGroup === 'BAMA';
        });
        setSelectedSlugs(init);
    }, [isOpen, initialSource]);

    const filteredRecords = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return allRecords.filter((rec) => {
            if (activeSource === 'SAIPA') {
                if (rec.brandGroup !== 'SAIPA') return false;
                if (brandFilter === 'SAIPA_PRODUCING' && rec.category !== 'producing') return false;
                if (brandFilter === 'SAIPA_IMPORTED' && rec.category !== 'imported') return false;
            } else if (activeSource === 'IKCO') {
                if (rec.brandGroup !== 'IKCO') return false;
            } else if (activeSource === 'BAHMAN') {
                if (rec.brandGroup !== 'BAHMAN') return false;
            } else {
                // BAMA mode: browse all 142 cars with brand filters
                if (brandFilter === 'SAIPA_PRODUCING') {
                    if (!(rec.brandGroup === 'SAIPA' && rec.category === 'producing')) return false;
                } else if (brandFilter === 'SAIPA_IMPORTED') {
                    if (!(rec.brandGroup === 'SAIPA' && rec.category === 'imported')) return false;
                } else if (brandFilter === 'IKCO' && rec.brandGroup !== 'IKCO') {
                    return false;
                } else if (brandFilter === 'BAHMAN' && rec.brandGroup !== 'BAHMAN') {
                    return false;
                } else if (brandFilter === 'BAMA' && rec.brandGroup !== 'BAMA') {
                    return false;
                } else if (brandFilter === 'KMC_JAC' && rec.brandGroup !== 'KMC' && rec.brandGroup !== 'JAC') {
                    return false;
                }
            }

            if (q) {
                const hay = `${rec.fullName} ${rec.brandFa} ${rec.brandName} ${rec.modelName} ${rec.yearRange}`.toLowerCase();
                return hay.includes(q);
            }
            return true;
        });
    }, [allRecords, activeSource, brandFilter, searchQuery]);

    const matchRows = useMemo(() => {
        return filteredRecords.map((rec) => {
            const matchedCar =
                existingCars.find((c) => {
                    if (rec.brandGroup === 'KMC' || rec.brandGroup === 'JAC') {
                        const km = findKermanMotorProduct(c);
                        if (km) {
                            const bamaForKm = findBamaReviewForCar(c, {
                                onlyGroups: ['KMC', 'JAC'],
                            });
                            return bamaForKm?.slug === rec.slug;
                        }
                    }
                    const bamaMatch = findBamaReviewForCar(c);
                    return bamaMatch?.slug === rec.slug;
                }) || null;
            return { rec, matchedCar };
        });
    }, [filteredRecords, existingCars]);

    if (!isOpen) return null;

    const meta = SOURCE_META[activeSource];
    const selectedRows = matchRows.filter((r) => selectedSlugs[r.rec.slug]);
    const allSelected = matchRows.length > 0 && selectedRows.length === matchRows.length;
    const newCount = matchRows.filter((r) => !r.matchedCar).length;
    const existingCount = matchRows.filter((r) => Boolean(r.matchedCar)).length;

    const counts = {
        saipaProd: allRecords.filter((r) => r.brandGroup === 'SAIPA' && r.category === 'producing').length,
        saipaImp: allRecords.filter((r) => r.brandGroup === 'SAIPA' && r.category === 'imported').length,
        ikco: allRecords.filter((r) => r.brandGroup === 'IKCO').length,
        bahman: allRecords.filter((r) => r.brandGroup === 'BAHMAN').length,
        kmcJac: allRecords.filter((r) => r.brandGroup === 'KMC' || r.brandGroup === 'JAC').length,
        bama: allRecords.filter((r) => r.brandGroup === 'BAMA').length,
    };

    const toggleAll = () => {
        const next: Record<string, boolean> = { ...selectedSlugs };
        const shouldSelect = !allSelected;
        matchRows.forEach((r) => {
            next[r.rec.slug] = shouldSelect;
        });
        setSelectedSlugs(next);
    };

    const handleLiveRefreshSingle = async (rec: BamaCarReviewRecord) => {
        if (refreshingSlug || isSyncing) return;
        setRefreshingSlug(rec.slug);
        setLiveRefreshMsg(null);
        try {
            const fresh = await refreshBamaReviewLive(rec.reviewUrl, {
                slug: rec.slug,
                brandKey: rec.brandKey,
                brandGroup: rec.brandGroup,
                category: rec.category,
                aliases: rec.aliases,
            });
            setDataVersion((v) => v + 1);
            setLiveRefreshMsg(
                `اطلاعات زنده «${fresh.fullName}» بروزرسانی شد (${fresh.images.length} تصویر و ${fresh.userReviews.length} نظر کاربر).`
            );
        } catch (err) {
            setLiveRefreshMsg(
                err instanceof Error ? err.message : 'خطا در بروزرسانی زنده از باما.'
            );
        } finally {
            setRefreshingSlug(null);
        }
    };

    const applyFieldsToCar = (existing: Car, rec: BamaCarReviewRecord): Car => {
        const overwrite = mode === 'overwrite';
        const imgSlots = mapImagesToCarSlots(rec.images);
        const pick = (current: string | null | undefined, incoming: string, enabled: boolean) => {
            if (!enabled) return current || '';
            const cur = (current || '').trim();
            const inc = (incoming || '').trim();
            if (overwrite && inc) return inc;
            return cur || inc;
        };

        const brandFallback =
            rec.brandGroup === 'KMC' || rec.brandGroup === 'JAC'
                ? rec.brandGroup
                : getBrandGroupPersianLabel(rec.brandGroup);

        return {
            ...existing,
            brand: pick(existing.brand, brandFallback, true),
            technical_specs: pick(existing.technical_specs, rec.technical_specs, syncSpecs),
            comfort_features: pick(existing.comfort_features, rec.comfort_features, syncFeatures),
            main_image_url: pick(existing.main_image_url, imgSlots.main_image_url, syncImages),
            front_image_url: pick(existing.front_image_url, imgSlots.front_image_url, syncImages),
            side_image_url: pick(existing.side_image_url, imgSlots.side_image_url, syncImages),
            rear_image_url: pick(existing.rear_image_url, imgSlots.rear_image_url, syncImages),
            dashboard_image_url: pick(
                existing.dashboard_image_url,
                imgSlots.dashboard_image_url,
                syncImages
            ),
            interior_image_1_url: pick(
                existing.interior_image_1_url,
                imgSlots.interior_image_1_url,
                syncImages
            ),
            interior_image_2_url: pick(
                existing.interior_image_2_url,
                imgSlots.interior_image_2_url,
                syncImages
            ),
        };
    };

    const handleSync = async () => {
        if (selectedRows.length === 0 || isSyncing) return;
        setIsSyncing(true);
        setErrorList([]);
        setDoneSummary(null);

        let created = 0;
        let updated = 0;
        let failed = 0;
        const errs: string[] = [];

        for (let i = 0; i < selectedRows.length; i++) {
            const { rec, matchedCar } = selectedRows[i];
            setProgress({
                current: i + 1,
                total: selectedRows.length,
                label: rec.fullName,
            });

            try {
                if (matchedCar) {
                    const updatedPayload = applyFieldsToCar(matchedCar, rec);
                    await updateCar(matchedCar.id, updatedPayload);
                    updated++;
                } else {
                    const base = buildCarPayloadFromMultiBrand(toMultiBrandProduct(rec));
                    const payload: Omit<Car, 'id'> = {
                        ...base,
                        brand:
                            rec.brandGroup === 'KMC' || rec.brandGroup === 'JAC'
                                ? rec.brandGroup
                                : base.brand,
                        technical_specs: syncSpecs ? base.technical_specs : '',
                        comfort_features: syncFeatures ? base.comfort_features : '',
                        main_image_url: syncImages ? base.main_image_url : '',
                        front_image_url: syncImages ? base.front_image_url : '',
                        side_image_url: syncImages ? base.side_image_url : '',
                        rear_image_url: syncImages ? base.rear_image_url : '',
                        dashboard_image_url: syncImages ? base.dashboard_image_url : '',
                        interior_image_1_url: syncImages ? base.interior_image_1_url : '',
                        interior_image_2_url: syncImages ? base.interior_image_2_url : '',
                    };
                    await createCar(payload);
                    created++;
                }
            } catch (err) {
                failed++;
                const msg = err instanceof Error ? err.message : 'خطای نامشخص';
                errs.push(`${rec.fullName}: ${msg}`);
            }
        }

        const summary = { created, updated, failed };
        setErrorList(errs);
        setDoneSummary(summary);
        setIsSyncing(false);
        onSyncComplete(summary);
    };

    return (
        <div
            className="fixed inset-0 z-[80] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
            role="dialog"
            aria-modal="true"
            onClick={() => !isSyncing && onClose()}
        >
            <div
                className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className={`px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-gradient-to-l ${meta.accent}`}>
                    <div className="min-w-0">
                        <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                            <Download className="w-5 h-5 text-indigo-600 shrink-0" />
                            {meta.title}
                        </h2>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                            منبع فعال و واقعی: <span className="font-bold">bama.ir/car-reviews</span> —
                            {' '}{matchRows.length.toLocaleString('fa-IR')} مدل در این بخش ({newCount.toLocaleString('fa-IR')} جدید، {existingCount.toLocaleString('fa-IR')} موجود در اتولید)
                            {syncMeta.refreshedCount > 0
                                ? ` • ${syncMeta.refreshedCount.toLocaleString('fa-IR')} بروزرسانی زنده`
                                : ` • آخرین دریافت: ${syncMeta.snapshotDate}`}
                        </p>
                    </div>
                    <button
                        type="button"
                        disabled={isSyncing}
                        onClick={onClose}
                        className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500 disabled:opacity-40 shrink-0"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Source Tabs */}
                <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 bg-slate-50/70 dark:bg-slate-800/30">
                    {(
                        [
                            { id: 'SAIPA', label: `سایپا (${counts.saipaProd + counts.saipaImp})`, border: 'border-sky-600 text-sky-700 dark:text-sky-300' },
                            { id: 'IKCO', label: `ایران‌خودرو (${counts.ikco})`, border: 'border-blue-600 text-blue-700 dark:text-blue-300' },
                            { id: 'BAHMAN', label: `بهمن‌موتور (${counts.bahman})`, border: 'border-violet-600 text-violet-700 dark:text-violet-300' },
                            { id: 'BAMA', label: `همه / باما (${allRecords.length})`, border: 'border-amber-500 text-amber-700 dark:text-amber-300' },
                        ] as Array<{ id: SyncSourceKey; label: string; border: string }>
                    ).map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            disabled={isSyncing}
                            onClick={() => {
                                setActiveSource(tab.id);
                                setActiveTab(tab.id === 'BAMA' ? 'bama' : 'brands');
                                setBrandFilter('ALL');
                                setDoneSummary(null);
                                setErrorList([]);
                                const nextSel: Record<string, boolean> = {};
                                allRecords.forEach((r) => {
                                    if (tab.id === 'SAIPA') nextSel[r.slug] = r.brandGroup === 'SAIPA';
                                    else if (tab.id === 'IKCO') nextSel[r.slug] = r.brandGroup === 'IKCO';
                                    else if (tab.id === 'BAHMAN') nextSel[r.slug] = r.brandGroup === 'BAHMAN';
                                    else nextSel[r.slug] = r.brandGroup === 'BAMA';
                                });
                                setSelectedSlugs(nextSel);
                            }}
                            className={`px-4 py-2 text-xs font-black rounded-t-xl border-b-2 transition cursor-pointer disabled:opacity-50 ${
                                activeSource === tab.id
                                    ? `${tab.border} bg-white dark:bg-slate-900`
                                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                {/* Controls */}
                <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5 bg-slate-50 dark:bg-slate-800/50 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {activeSource === 'SAIPA' &&
                                [
                                    { id: 'ALL', label: `همه سایپا (${counts.saipaProd + counts.saipaImp})` },
                                    { id: 'SAIPA_PRODUCING', label: `تولیدی (${counts.saipaProd})` },
                                    { id: 'SAIPA_IMPORTED', label: `وارداتی (${counts.saipaImp})` },
                                ].map((b) => (
                                    <button
                                        key={b.id}
                                        type="button"
                                        disabled={isSyncing}
                                        onClick={() => setBrandFilter(b.id as BrandFilter)}
                                        className={`px-2.5 py-1 rounded-xl font-bold transition cursor-pointer ${
                                            brandFilter === b.id
                                                ? 'bg-sky-600 text-white shadow-sm'
                                                : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600'
                                        }`}
                                    >
                                        {b.label}
                                    </button>
                                ))}
                            {activeSource === 'BAMA' &&
                                [
                                    { id: 'ALL', label: `همه (${allRecords.length})` },
                                    { id: 'SAIPA_PRODUCING', label: `سایپا تولیدی (${counts.saipaProd})` },
                                    { id: 'SAIPA_IMPORTED', label: `سایپا وارداتی (${counts.saipaImp})` },
                                    { id: 'IKCO', label: `ایران‌خودرو (${counts.ikco})` },
                                    { id: 'BAHMAN', label: `بهمن‌موتور (${counts.bahman})` },
                                    { id: 'KMC_JAC', label: `KMC/JAC (${counts.kmcJac})` },
                                    { id: 'BAMA', label: `سایر/وارداتی باما (${counts.bama})` },
                                ].map((b) => (
                                    <button
                                        key={b.id}
                                        type="button"
                                        disabled={isSyncing}
                                        onClick={() => setBrandFilter(b.id as BrandFilter)}
                                        className={`px-2.5 py-1 rounded-xl font-bold transition cursor-pointer ${
                                            brandFilter === b.id
                                                ? 'bg-amber-600 text-white shadow-sm'
                                                : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600'
                                        }`}
                                    >
                                        {b.label}
                                    </button>
                                ))}
                            {(activeSource === 'IKCO' || activeSource === 'BAHMAN') && (
                                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                    نمایش اختصاصی محصولات {meta.badge} ({matchRows.length.toLocaleString('fa-IR')} مدل)
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                            <div className="relative">
                                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="جستجو مدل یا سال..."
                                    className="pr-8 pl-3 py-1 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-xs outline-none focus:ring-2 focus:ring-indigo-500 w-44"
                                />
                            </div>
                            <button
                                type="button"
                                disabled={isSyncing}
                                onClick={toggleAll}
                                className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap disabled:opacity-50 cursor-pointer"
                            >
                                {allSelected ? 'لغو انتخاب' : 'انتخاب همه'}
                            </button>
                        </div>
                    </div>

                    {/* Mode Radio + Field Toggles */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                        <div className="flex flex-wrap items-center gap-4">
                            <span className="font-bold text-slate-600 dark:text-slate-300">نحوه انتقال:</span>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                                <input
                                    type="radio"
                                    name="multibrand-sync-mode"
                                    value="fill-empty"
                                    checked={mode === 'fill-empty'}
                                    onChange={() => setMode('fill-empty')}
                                    className="accent-indigo-600"
                                />
                                فقط تکمیل فیلدهای خالی
                            </label>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                                <input
                                    type="radio"
                                    name="multibrand-sync-mode"
                                    value="overwrite"
                                    checked={mode === 'overwrite'}
                                    onChange={() => setMode('overwrite')}
                                    className="accent-indigo-600"
                                />
                                جایگزینی کامل مشخصات
                            </label>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            <label className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={syncSpecs}
                                    onChange={(e) => setSyncSpecs(e.target.checked)}
                                    className="accent-indigo-600"
                                />
                                مشخصات فنی
                            </label>
                            <label className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={syncFeatures}
                                    onChange={(e) => setSyncFeatures(e.target.checked)}
                                    className="accent-indigo-600"
                                />
                                امکانات رفاهی
                            </label>
                            <label className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={syncImages}
                                    onChange={(e) => setSyncImages(e.target.checked)}
                                    className="accent-indigo-600"
                                />
                                تصاویر (تا ۷ زاویه)
                            </label>
                        </div>
                    </div>

                    {liveRefreshMsg && (
                        <div className="rounded-xl px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-[11px]">
                            {liveRefreshMsg}
                        </div>
                    )}
                </div>

                {/* Product List */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2">
                    {matchRows.length === 0 ? (
                        <div className="py-12 text-center text-xs text-slate-500">
                            مدلی با این فیلتر یافت نشد.
                        </div>
                    ) : (
                        matchRows.map(({ rec, matchedCar }) => {
                            const checked = Boolean(selectedSlugs[rec.slug]);
                            const specsCount = rec.technical_specs.split('\n').filter(Boolean).length;
                            const equipCount = rec.comfort_features.split('\n').filter(Boolean).length;
                            const thumb = rec.images[0] || '';
                            return (
                                <label
                                    key={rec.slug}
                                    className={`flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl border transition cursor-pointer ${
                                        checked
                                            ? 'border-indigo-300 bg-indigo-50/40 dark:border-indigo-700 dark:bg-indigo-950/30'
                                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                    }`}
                                >
                                    <div className="flex items-center gap-3 min-w-0 flex-1">
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            disabled={isSyncing}
                                            onChange={() =>
                                                setSelectedSlugs((prev) => ({
                                                    ...prev,
                                                    [rec.slug]: !prev[rec.slug],
                                                }))
                                            }
                                            className="w-4 h-4 accent-indigo-600 shrink-0"
                                        />
                                        {thumb ? (
                                            <img
                                                src={thumb}
                                                alt={rec.fullName}
                                                className="w-20 h-12 rounded-lg object-cover bg-slate-200 dark:bg-slate-700 shrink-0"
                                                loading="lazy"
                                            />
                                        ) : (
                                            <div className="w-20 h-12 rounded-lg bg-slate-200 dark:bg-slate-700 flex items-center justify-center shrink-0 text-slate-400">
                                                <ImageIcon className="w-4 h-4" />
                                            </div>
                                        )}
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className="font-black text-xs sm:text-sm text-slate-900 dark:text-white">
                                                    {rec.fullName}
                                                </span>
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                                    {getBrandGroupPersianLabel(rec.brandGroup)}
                                                </span>
                                                {rec.brandGroup === 'SAIPA' && (
                                                    <span
                                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                            rec.category === 'imported'
                                                                ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300'
                                                                : 'bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300'
                                                        }`}
                                                    >
                                                        {getCategoryPersianLabel(rec.category)}
                                                    </span>
                                                )}
                                                {matchedCar ? (
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
                                                        موجود در اتولید
                                                    </span>
                                                ) : (
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                                                        جدید
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                                <span>{specsCount} مشخصه فنی</span>
                                                <span>• {equipCount} امکانات</span>
                                                <span className="inline-flex items-center gap-0.5">
                                                    • <ImageIcon className="w-3 h-3" /> {rec.images.length} تصویر
                                                </span>
                                                <span className="inline-flex items-center gap-0.5">
                                                    • <MessageSquare className="w-3 h-3" /> {rec.userReviews.length} نظر ({rec.commentsCount} کل)
                                                </span>
                                                {rec.rating > 0 && (
                                                    <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-bold">
                                                        • <Star className="w-3 h-3 fill-amber-400" /> {rec.rating}
                                                    </span>
                                                )}
                                                {rec.yearRange && <span>• {rec.yearRange}</span>}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 text-[10px] font-bold shrink-0">
                                        <button
                                            type="button"
                                            disabled={isSyncing || refreshingSlug !== null}
                                            onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                handleLiveRefreshSingle(rec);
                                            }}
                                            className="px-2 py-1 rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 hover:bg-amber-200 transition inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                                            title="دریافت مجدد مشخصات، تصاویر و نظرات زنده از باما"
                                        >
                                            <RefreshCw
                                                className={`w-3 h-3 ${
                                                    refreshingSlug === rec.slug ? 'animate-spin' : ''
                                                }`}
                                            />
                                            زنده
                                        </button>
                                        <a
                                            href={rec.reviewUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="px-2 py-1 rounded-lg bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300 hover:underline inline-flex items-center gap-1"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <ExternalLink className="w-3 h-3" />
                                            باما
                                        </a>
                                    </div>
                                </label>
                            );
                        })
                    )}

                    {/* Progress & Result */}
                    {isSyncing && (
                        <div className="mt-4 p-4 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 space-y-2">
                            <div className="flex items-center justify-between text-xs font-bold text-indigo-800 dark:text-indigo-200">
                                <span className="flex items-center gap-2">
                                    <RefreshCw className="w-4 h-4 animate-spin" />
                                    در حال انتقال {progress.label}...
                                </span>
                                <span>
                                    {progress.current}/{progress.total}
                                </span>
                            </div>
                            <div className="h-2 rounded-full bg-indigo-200 dark:bg-indigo-900 overflow-hidden">
                                <div
                                    className="h-full bg-indigo-600 transition-all"
                                    style={{
                                        width: `${
                                            progress.total
                                                ? (progress.current / progress.total) * 100
                                                : 0
                                        }%`,
                                    }}
                                />
                            </div>
                        </div>
                    )}

                    {doneSummary && (
                        <div className="mt-4 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2 text-xs">
                            <div className="flex items-center gap-2 font-black text-emerald-800 dark:text-emerald-200">
                                <CheckCircle2 className="w-4 h-4" />
                                همگام‌سازی انجام شد: {doneSummary.created.toLocaleString('fa-IR')} خودروی جدید افزوده شد،{' '}
                                {doneSummary.updated.toLocaleString('fa-IR')} خودرو بروزرسانی شد
                                {doneSummary.failed > 0
                                    ? ` و ${doneSummary.failed.toLocaleString('fa-IR')} مورد با خطا مواجه شد.`
                                    : '.'}
                            </div>
                            {errorList.length > 0 && (
                                <ul className="space-y-1 text-rose-700 dark:text-rose-300 max-h-32 overflow-y-auto">
                                    {errorList.map((e, i) => (
                                        <li key={i} className="flex items-center gap-1.5">
                                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                            {e}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        {selectedRows.length.toLocaleString('fa-IR')} مدل انتخاب شده • نظرات کاربران و امتیازات باما به‌صورت خودکار در پنجره جزئیات همه خودروها نمایش داده می‌شود.
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={isSyncing}
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                        >
                            بستن
                        </button>
                        <button
                            type="button"
                            disabled={isSyncing || selectedRows.length === 0}
                            onClick={handleSync}
                            className={`px-5 py-2 rounded-xl text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition disabled:opacity-50 cursor-pointer ${meta.btn}`}
                        >
                            <Download className="w-4 h-4" />
                            {isSyncing ? 'در حال انتقال...' : `شروع همگام‌سازی ${meta.badge}`}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default MultiBrandSyncModal;

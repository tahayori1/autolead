import React, { useMemo, useState } from 'react';
import { MULTIBRAND_CATALOG_PRODUCTS, type MultiBrandCarProduct } from '../data/multiBrandCarCatalog';
import {
    enrichCarWithKermanMotor,
    findKermanMotorProduct,
} from '../utils/kermanMotorResources';
import { findMultiBrandProduct } from '../data/multiBrandCarCatalog';
import { createCar, updateCar } from '../services/api';
import type { Car } from '../types';
import {
    BookOpen,
    CheckCircle2,
    Download,
    FileText,
    RefreshCw,
    Rotate3d,
    Video,
    X,
    AlertCircle,
} from 'lucide-react';

interface MultiBrandSyncModalProps {
    isOpen: boolean;
    existingCars: Car[];
    onClose: () => void;
    onSyncComplete: (summary: { created: number; updated: number; failed: number }) => void;
}

const MultiBrandSyncModal: React.FC<MultiBrandSyncModalProps> = ({
    isOpen,
    existingCars,
    onClose,
    onSyncComplete,
}) => {
    const [mode, setMode] = useState<'fill-empty' | 'overwrite'>('fill-empty');
    const [selectedBrandFilter, setSelectedBrandFilter] = useState<'ALL' | 'SAIPA' | 'IKCO' | 'BAHMAN' | 'BAMA'>('ALL');
    const [isSyncing, setIsSyncing] = useState(false);
    const [progress, setProgress] = useState<{ current: number; total: number; label: string }>({
        current: 0,
        total: 0,
        label: '',
    });
    const [errorList, setErrorList] = useState<string[]>([]);
    const [doneSummary, setDoneSummary] = useState<{ created: number; updated: number; failed: number } | null>(null);

    const filteredProducts = useMemo(() => {
        if (selectedBrandFilter === 'ALL') return MULTIBRAND_CATALOG_PRODUCTS;
        return MULTIBRAND_CATALOG_PRODUCTS.filter((p) => p.brand === selectedBrandFilter);
    }, [selectedBrandFilter]);

    const matchRows = useMemo(() => {
        return filteredProducts.map((official) => {
            const matchedCar =
                existingCars.find(
                    (c) =>
                        findMultiBrandProduct(c)?.slug === official.slug ||
                        findKermanMotorProduct(c)?.slug === official.slug
                ) || null;
            return { official, matchedCar };
        });
    }, [filteredProducts, existingCars]);

    const newCount = matchRows.filter((r) => !r.matchedCar).length;
    const existingCount = matchRows.filter((r) => Boolean(r.matchedCar)).length;

    const [selectedSlugs, setSelectedSlugs] = useState<Record<string, boolean>>(() => {
        const init: Record<string, boolean> = {};
        MULTIBRAND_CATALOG_PRODUCTS.forEach((p) => {
            init[p.slug] = true;
        });
        return init;
    });

    if (!isOpen) return null;

    const selectedRows = matchRows.filter((r) => selectedSlugs[r.official.slug]);
    const allSelected = selectedRows.length === matchRows.length;

    const toggleAll = () => {
        const next: Record<string, boolean> = { ...selectedSlugs };
        const shouldSelect = !allSelected;
        matchRows.forEach((r) => {
            next[r.official.slug] = shouldSelect;
        });
        setSelectedSlugs(next);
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
            const { official, matchedCar } = selectedRows[i];
            setProgress({
                current: i + 1,
                total: selectedRows.length,
                label: official.name,
            });

            try {
                const payload: Omit<Car, 'id'> = {
                    name: official.name,
                    brand: official.brand === 'SAIPA' ? 'سایپا' : official.brand === 'IKCO' ? 'ایران خودرو' : official.brand === 'BAHMAN' ? 'بهمن موتور' : 'باما',
                    technical_specs: official.technical_specs,
                    comfort_features: official.comfort_features,
                    main_image_url: official.main_image_url,
                    front_image_url: official.front_image_url,
                    side_image_url: official.side_image_url,
                    rear_image_url: official.rear_image_url,
                    dashboard_image_url: official.dashboard_image_url,
                    interior_image_1_url: official.interior_image_1_url,
                    interior_image_2_url: official.interior_image_2_url,
                };

                if (matchedCar) {
                    const enriched = enrichCarWithKermanMotor(matchedCar, mode === 'overwrite');
                    await updateCar(matchedCar.id, enriched);
                    updated++;
                } else {
                    await createCar(payload);
                    created++;
                }
            } catch (err) {
                failed++;
                const msg = err instanceof Error ? err.message : 'خطای نامشخص';
                errs.push(`${official.name}: ${msg}`);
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
                className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-gradient-to-l from-indigo-50 to-white dark:from-slate-800 dark:to-slate-900">
                    <div>
                        <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                            <Download className="w-5 h-5 text-indigo-600" />
                            همگام‌سازی و انتقال مشخصات محصولات سایپا، ایران‌خودرو، بهمن‌موتور و باما
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            منابع رسمی: saipacorp.com، ikco.ir، bahman.ir و bama.ir — {filteredProducts.length.toLocaleString('fa-IR')} مدل در این دسته ({newCount.toLocaleString('fa-IR')} جدید، {existingCount.toLocaleString('fa-IR')} موجود)
                        </p>
                    </div>
                    <button
                        type="button"
                        disabled={isSyncing}
                        onClick={onClose}
                        className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500 disabled:opacity-40"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Filter & Mode Controls */}
                <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/50 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-600 dark:text-slate-300">برند:</span>
                        {(
                            [
                                { id: 'ALL', label: 'همه' },
                                { id: 'SAIPA', label: 'سایپا' },
                                { id: 'IKCO', label: 'ایران خودرو' },
                                { id: 'BAHMAN', label: 'بهمن موتور' },
                                { id: 'BAMA', label: 'مرجع باما' },
                            ] as const
                        ).map((b) => (
                            <button
                                key={b.id}
                                type="button"
                                disabled={isSyncing}
                                onClick={() => setSelectedBrandFilter(b.id)}
                                className={`px-3 py-1 rounded-xl font-bold transition cursor-pointer ${
                                    selectedBrandFilter === b.id
                                        ? 'bg-indigo-600 text-white shadow-sm'
                                        : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600'
                                }`}
                            >
                                {b.label}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        disabled={isSyncing}
                        onClick={toggleAll}
                        className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
                    >
                        {allSelected ? 'لغو انتخاب همه' : 'انتخاب همه'}
                    </button>
                </div>

                {/* Product List */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2">
                    {matchRows.map(({ official, matchedCar }) => {
                        const checked = Boolean(selectedSlugs[official.slug]);
                        const specsCount = official.technical_specs.split('\n').filter(Boolean).length;
                        const equipCount = official.comfort_features.split('\n').filter(Boolean).length;
                        return (
                            <label
                                key={official.slug}
                                className={`flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl border transition cursor-pointer ${
                                    checked
                                        ? 'border-indigo-300 bg-indigo-50/50 dark:border-indigo-700 dark:bg-indigo-950/30'
                                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                }`}
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <input
                                        type="checkbox"
                                        checked={checked}
                                        disabled={isSyncing}
                                        onChange={() =>
                                            setSelectedSlugs((prev) => ({
                                                ...prev,
                                                [official.slug]: !prev[official.slug],
                                            }))
                                        }
                                        className="w-4 h-4 accent-indigo-600"
                                    />
                                    <img
                                        src={official.main_image_url}
                                        alt={official.name}
                                        className="w-16 h-11 rounded-lg object-cover bg-slate-200 dark:bg-slate-700 shrink-0"
                                        loading="lazy"
                                    />
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="font-black text-xs sm:text-sm text-slate-900 dark:text-white">
                                                {official.name}
                                            </span>
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                                {official.brand}
                                            </span>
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
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                            {specsCount} مشخصه فنی • {equipCount} امکانات رفاهی
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-1.5 text-[10px] font-bold">
                                    <a
                                        href={official.productPageUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300 hover:underline"
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        منبع رسمی
                                    </a>
                                </div>
                            </label>
                        );
                    })}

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
                                    style={{ width: `${progress.total ? (progress.current / progress.total) * 100 : 0}%` }}
                                />
                            </div>
                        </div>
                    )}

                    {doneSummary && (
                        <div className="mt-4 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2 text-xs">
                            <div className="flex items-center gap-2 font-black text-emerald-800 dark:text-emerald-200">
                                <CheckCircle2 className="w-4 h-4" />
                                همگام‌سازی انجام شد: {doneSummary.created} خودروی جدید افزوده شد، {doneSummary.updated} خودرو بروزرسانی شد
                                {doneSummary.failed > 0 ? ` و ${doneSummary.failed} مورد با خطا مواجه شد.` : '.'}
                            </div>
                            {errorList.length > 0 && (
                                <ul className="space-y-1 text-rose-700 dark:text-rose-300">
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
                <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-3">
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        {selectedRows.length.toLocaleString('fa-IR')} مدل انتخاب شده
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={isSyncing}
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-bold transition disabled:opacity-50"
                        >
                            بستن
                        </button>
                        <button
                            type="button"
                            disabled={isSyncing || selectedRows.length === 0}
                            onClick={handleSync}
                            className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition disabled:opacity-50"
                        >
                            <Download className="w-4 h-4" />
                            {isSyncing ? 'در حال انتقال...' : 'شروع انتقال به اتولید'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default MultiBrandSyncModal;

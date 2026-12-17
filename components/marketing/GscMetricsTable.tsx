import React, { useMemo, useState } from 'react';
import {
    Search,
    ArrowUpDown,
    ChevronLeft,
    ChevronRight,
    Sparkles,
    ExternalLink,
    Copy,
    Check,
} from 'lucide-react';
import type { GscMetricRow } from '../../types';
import {
    formatGscGregorianToJalali,
    safeDecodeGscUrl,
    translateGscDevice,
} from '../../utils/gscReportsStore';

interface GscMetricsTableProps {
    rows: GscMetricRow[];
    kind: 'queries' | 'pages' | 'countries' | 'devices' | 'searchAppearances' | 'dates';
    labelHeader: string;
    totalClicksBase?: number;
}

type SortKey = 'clicks' | 'impressions' | 'ctr' | 'position';
const PAGE_SIZE = 50;

export const GscMetricsTable: React.FC<GscMetricsTableProps> = ({
    rows,
    kind,
    labelHeader,
    totalClicksBase = 0,
}) => {
    const [search, setSearch] = useState('');
    const [sortKey, setSortKey] = useState<SortKey>(kind === 'dates' ? 'clicks' : 'clicks');
    const [sortDesc, setSortDesc] = useState<boolean>(true);
    const [onlySeoOpportunities, setOnlySeoOpportunities] = useState(false);
    const [page, setPage] = useState(1);
    const [copiedLabel, setCopiedLabel] = useState<string | null>(null);

    const handleSort = (key: SortKey) => {
        if (sortKey === key) {
            setSortDesc((prev) => !prev);
        } else {
            setSortKey(key);
            setSortDesc(key !== 'position'); // position better when smaller
        }
        setPage(1);
    };

    const filteredAndSorted = useMemo(() => {
        const q = search.trim().toLowerCase();
        const filtered = rows.filter((r) => {
            if (onlySeoOpportunities) {
                if (!(r.position >= 4 && r.position <= 20 && r.impressions >= 50)) return false;
            }
            if (!q) return true;
            const displayLabel =
                kind === 'pages'
                    ? safeDecodeGscUrl(r.label).toLowerCase()
                    : kind === 'devices'
                      ? `${r.label} ${translateGscDevice(r.label)}`.toLowerCase()
                      : kind === 'dates'
                        ? `${r.label} ${formatGscGregorianToJalali(r.label)}`.toLowerCase()
                        : r.label.toLowerCase();
            return displayLabel.includes(q);
        });

        const sorted = [...filtered].sort((a, b) => {
            const diff = a[sortKey] - b[sortKey];
            return sortDesc ? -diff : diff;
        });
        return sorted;
    }, [rows, search, sortKey, sortDesc, onlySeoOpportunities, kind]);

    const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const pagedRows = useMemo(() => {
        const start = (safePage - 1) * PAGE_SIZE;
        return filteredAndSorted.slice(start, start + PAGE_SIZE);
    }, [filteredAndSorted, safePage]);

    const handleCopy = (text: string) => {
        navigator.clipboard?.writeText(text).catch(() => {});
        setCopiedLabel(text);
        setTimeout(() => setCopiedLabel(null), 1500);
    };

    const formatDisplayLabel = (raw: string) => {
        if (kind === 'pages') return safeDecodeGscUrl(raw);
        if (kind === 'devices') return translateGscDevice(raw);
        return raw;
    };

    return (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
            {/* Search & Quick Filters */}
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => {
                            setSearch(e.target.value);
                            setPage(1);
                        }}
                        placeholder={`جستجو در ${labelHeader}...`}
                        className="w-full pr-9 pl-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs outline-none focus:ring-2 focus:ring-indigo-500 dark:text-white"
                    />
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    {(kind === 'queries' || kind === 'pages') && (
                        <button
                            type="button"
                            onClick={() => {
                                setOnlySeoOpportunities((v) => !v);
                                setPage(1);
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 ${
                                onlySeoOpportunities
                                    ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                                    : 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100'
                            }`}
                            title="نمایش عبارات/صفحاتی با رتبه ۴ تا ۲۰ و حداقل ۵۰ نمایش که با بهینه‌سازی سریع به صفحه اول یا رتبه‌های برتر می‌رسند"
                        >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>فرصت‌های طلایی سئو (رتبه ۴ تا ۲۰)</span>
                        </button>
                    )}

                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 rounded-xl font-mono">
                        {filteredAndSorted.length.toLocaleString('fa-IR')} ردیف
                    </span>
                </div>
            </div>

            <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-850 text-slate-500 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800">
                        <tr>
                            <th className="p-3.5 w-12 text-center">#</th>
                            <th className="p-3.5">{labelHeader}</th>
                            <th className="p-3.5">
                                <button
                                    type="button"
                                    onClick={() => handleSort('clicks')}
                                    className="inline-flex items-center gap-1 hover:text-indigo-600 transition font-bold"
                                >
                                    <span>کلیک (Clicks)</span>
                                    <ArrowUpDown className="w-3 h-3" />
                                </button>
                            </th>
                            <th className="p-3.5">
                                <button
                                    type="button"
                                    onClick={() => handleSort('impressions')}
                                    className="inline-flex items-center gap-1 hover:text-indigo-600 transition font-bold"
                                >
                                    <span>نمایش (Impressions)</span>
                                    <ArrowUpDown className="w-3 h-3" />
                                </button>
                            </th>
                            <th className="p-3.5">
                                <button
                                    type="button"
                                    onClick={() => handleSort('ctr')}
                                    className="inline-flex items-center gap-1 hover:text-indigo-600 transition font-bold"
                                >
                                    <span>نرخ کلیک (CTR)</span>
                                    <ArrowUpDown className="w-3 h-3" />
                                </button>
                            </th>
                            <th className="p-3.5">
                                <button
                                    type="button"
                                    onClick={() => handleSort('position')}
                                    className="inline-flex items-center gap-1 hover:text-indigo-600 transition font-bold"
                                >
                                    <span>جایگاه (Position)</span>
                                    <ArrowUpDown className="w-3 h-3" />
                                </button>
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                        {pagedRows.length > 0 ? (
                            pagedRows.map((row, idx) => {
                                const decoded = formatDisplayLabel(row.label);
                                const clickShare =
                                    totalClicksBase > 0
                                        ? Math.min(100, Math.round((row.clicks / totalClicksBase) * 1000) / 10)
                                        : 0;
                                const posColor =
                                    row.position > 0 && row.position <= 3
                                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                        : row.position <= 10
                                          ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                                          : row.position <= 20
                                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700';

                                return (
                                    <tr key={`${row.label}_${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-850/50 transition">
                                        <td className="p-3.5 text-center font-mono text-[11px] text-slate-400">
                                            {((safePage - 1) * PAGE_SIZE + idx + 1).toLocaleString('fa-IR')}
                                        </td>
                                        <td className="p-3.5 max-w-md">
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span
                                                        className={`font-bold text-slate-800 dark:text-white break-all ${
                                                            kind === 'pages' || kind === 'dates' ? 'font-mono text-[11px]' : ''
                                                        }`}
                                                        dir={kind === 'pages' || kind === 'dates' ? 'ltr' : 'auto'}
                                                    >
                                                        {decoded}
                                                    </span>
                                                    {kind === 'dates' && formatGscGregorianToJalali(row.label) && (
                                                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800 text-[10px] font-bold">
                                                            {formatGscGregorianToJalali(row.label)}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-1 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleCopy(decoded)}
                                                        title="کپی"
                                                        className="p-1 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition"
                                                    >
                                                        {copiedLabel === decoded ? (
                                                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                                                        ) : (
                                                            <Copy className="w-3.5 h-3.5" />
                                                        )}
                                                    </button>
                                                    {kind === 'pages' && /^https?:\/\//i.test(row.label) && (
                                                        <a
                                                            href={row.label}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            title="باز کردن صفحه"
                                                            className="p-1 rounded-md text-slate-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition"
                                                        >
                                                            <ExternalLink className="w-3.5 h-3.5" />
                                                        </a>
                                                    )}
                                                </div>
                                            </div>
                                        </td>
                                        <td className="p-3.5">
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono font-black text-indigo-600 dark:text-indigo-400">
                                                    {row.clicks.toLocaleString('fa-IR')}
                                                </span>
                                                {clickShare > 0 && (
                                                    <span className="text-[10px] font-mono text-slate-400">
                                                        ({clickShare.toLocaleString('fa-IR')}٪)
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-3.5 font-mono font-bold text-slate-700 dark:text-slate-300">
                                            {row.impressions.toLocaleString('fa-IR')}
                                        </td>
                                        <td className="p-3.5 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                            {row.ctr.toLocaleString('fa-IR')}٪
                                        </td>
                                        <td className="p-3.5">
                                            <span
                                                className={`inline-flex px-2 py-0.5 rounded-lg border font-mono font-bold text-[11px] ${posColor}`}
                                            >
                                                {row.position.toLocaleString('fa-IR')}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })
                        ) : (
                            <tr>
                                <td colSpan={6} className="p-10 text-center text-slate-400">
                                    موردی با این فیلتر یافت نشد.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900 text-xs">
                    <span className="text-slate-500 font-bold">
                        نمایش {((safePage - 1) * PAGE_SIZE + 1).toLocaleString('fa-IR')} تا{' '}
                        {Math.min(safePage * PAGE_SIZE, filteredAndSorted.length).toLocaleString('fa-IR')} از{' '}
                        {filteredAndSorted.length.toLocaleString('fa-IR')}
                    </span>
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            disabled={safePage <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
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
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

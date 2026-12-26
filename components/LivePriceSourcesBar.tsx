import React from 'react';
import {
    PRICE_SOURCES_REGISTRY,
    type PriceSourceKey,
    type SourceSyncStatus,
} from '../utils/livePriceSources';
import { ExternalLink, RefreshCw, CheckCircle2, Globe } from 'lucide-react';

interface LivePriceSourcesBarProps {
    statuses: SourceSyncStatus[];
    syncingTarget: 'all' | PriceSourceKey | null;
    selectedSourceFilter: string;
    onSelectSourceFilter: (sourceName: string) => void;
    onSync: (target: 'all' | PriceSourceKey) => void;
    syncFeedback?: { message: string; type: 'success' | 'error' } | null;
}

const LivePriceSourcesBar: React.FC<LivePriceSourcesBarProps> = ({
    statuses,
    syncingTarget,
    selectedSourceFilter,
    onSelectSourceFilter,
    onSync,
    syncFeedback,
}) => {
    const statusMap = new Map(statuses.map((s) => [s.key, s]));
    const totalCount = statuses.reduce((sum, s) => sum + s.count, 0);
    const isAnySyncing = syncingTarget !== null;

    return (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 shadow-sm p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                    <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                        <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        مراجع قیمت روز خودرو ({totalCount.toLocaleString('fa-IR')} قیمت فعال)
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        همگام‌سازی مستقیم از خودرو۴۵، همراه مکانیک، ایران جیب، کارنامه، car.ir، z4car، پدال و باما — برای فیلتر روی هر مرجع یا برای بروزرسانی زنده روی دکمه بازخوانی آن کلیک کنید.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {selectedSourceFilter !== 'all' && (
                        <button
                            type="button"
                            onClick={() => onSelectSourceFilter('all')}
                            className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
                        >
                            نمایش همه مراجع
                        </button>
                    )}
                    <button
                        type="button"
                        disabled={isAnySyncing}
                        onClick={() => onSync('all')}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition disabled:opacity-60 cursor-pointer"
                    >
                        <RefreshCw
                            className={`w-3.5 h-3.5 ${
                                syncingTarget === 'all' ? 'animate-spin' : ''
                            }`}
                        />
                        {syncingTarget === 'all'
                            ? 'در حال همگام‌سازی همه...'
                            : 'همگام‌سازی زنده همه مراجع'}
                    </button>
                </div>
            </div>

            {syncFeedback && (
                <div
                    className={`rounded-xl px-3 py-2 text-[11px] font-bold flex items-center gap-1.5 border ${
                        syncFeedback.type === 'success'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                            : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                    }`}
                >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    {syncFeedback.message}
                </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                {PRICE_SOURCES_REGISTRY.map((meta) => {
                    const st = statusMap.get(meta.key);
                    const isActive = selectedSourceFilter === meta.sourceName;
                    const isThisSyncing = syncingTarget === meta.key;

                    return (
                        <div
                            key={meta.key}
                            className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition ${
                                isActive ? meta.activeClass : meta.badgeClass
                            }`}
                        >
                            <button
                                type="button"
                                onClick={() =>
                                    onSelectSourceFilter(
                                        isActive ? 'all' : meta.sourceName
                                    )
                                }
                                className="text-right space-y-0.5 cursor-pointer"
                            >
                                <div className="text-xs font-black truncate">
                                    {meta.sourceName}
                                </div>
                                <div
                                    className={`text-[10px] font-bold ${
                                        isActive ? 'text-white/90' : 'opacity-80'
                                    }`}
                                >
                                    {(st?.count || 0).toLocaleString('fa-IR')} خودرو
                                </div>
                            </button>

                            <div className="flex items-center justify-between gap-1 pt-1 border-t border-current/15">
                                <button
                                    type="button"
                                    disabled={isAnySyncing}
                                    onClick={() => onSync(meta.key)}
                                    title={`همگام‌سازی زنده فقط از ${meta.sourceName}`}
                                    className={`inline-flex items-center gap-0.5 text-[10px] font-bold hover:opacity-80 disabled:opacity-50 cursor-pointer ${
                                        isActive ? 'text-white' : ''
                                    }`}
                                >
                                    <RefreshCw
                                        className={`w-3 h-3 ${
                                            isThisSyncing ? 'animate-spin' : ''
                                        }`}
                                    />
                                    بروز
                                </button>
                                <a
                                    href={meta.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`مشاهده سایت ${meta.sourceName}`}
                                    className="opacity-75 hover:opacity-100"
                                >
                                    <ExternalLink className="w-3 h-3" />
                                </a>
                            </div>
                        </div>
                    );
                })}
            </div>
        </section>
    );
};

export default LivePriceSourcesBar;

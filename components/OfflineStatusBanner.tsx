import React, { useEffect, useState } from 'react';
import { WifiOff, Wifi, RefreshCw, Database } from 'lucide-react';

export interface OfflineCacheBannerState {
    isBrowserOffline: boolean;
    usingCache: boolean;
    cacheUpdatedAtMs: number | null;
    showBackOnline: boolean;
}

export const useOfflineCacheStatus = (): OfflineCacheBannerState => {
    const [isBrowserOffline, setIsBrowserOffline] = useState<boolean>(
        typeof navigator !== 'undefined' ? !navigator.onLine : false
    );
    const [usingCache, setUsingCache] = useState<boolean>(false);
    const [cacheUpdatedAtMs, setCacheUpdatedAtMs] = useState<number | null>(null);
    const [showBackOnline, setShowBackOnline] = useState<boolean>(false);

    useEffect(() => {
        let backOnlineTimer: ReturnType<typeof setTimeout> | null = null;

        const handleOffline = () => {
            setIsBrowserOffline(true);
            setShowBackOnline(false);
        };

        const handleOnline = () => {
            setIsBrowserOffline(false);
            setUsingCache(false);
            setShowBackOnline(true);
            window.dispatchEvent(new CustomEvent('app-refresh'));
            if (backOnlineTimer) clearTimeout(backOnlineTimer);
            backOnlineTimer = setTimeout(() => setShowBackOnline(false), 4000);
        };

        const handleCacheUsed = (e: Event) => {
            const detail = (e as CustomEvent<{ updatedAtMs?: number }>).detail;
            setUsingCache(true);
            if (detail?.updatedAtMs) {
                setCacheUpdatedAtMs(detail.updatedAtMs);
            }
        };

        const handleNetworkReachable = () => {
            setUsingCache(false);
            if (typeof navigator === 'undefined' || navigator.onLine) {
                setShowBackOnline(true);
                if (backOnlineTimer) clearTimeout(backOnlineTimer);
                backOnlineTimer = setTimeout(() => setShowBackOnline(false), 3000);
            }
        };

        window.addEventListener('offline', handleOffline);
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline-cache-used', handleCacheUsed);
        window.addEventListener('offline-cache-online', handleNetworkReachable);

        return () => {
            window.removeEventListener('offline', handleOffline);
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline-cache-used', handleCacheUsed);
            window.removeEventListener('offline-cache-online', handleNetworkReachable);
            if (backOnlineTimer) clearTimeout(backOnlineTimer);
        };
    }, []);

    return { isBrowserOffline, usingCache, cacheUpdatedAtMs, showBackOnline };
};

interface OfflineStatusBannerProps {
    onRetry: () => void;
    variant?: 'banner' | 'embedded';
    externalState?: OfflineCacheBannerState;
}

const formatCacheTime = (ms: number | null): string => {
    if (!ms) return '';
    try {
        return new Date(ms).toLocaleTimeString('fa-IR', {
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return '';
    }
};

const OfflineStatusBannerView: React.FC<{
    onRetry: () => void;
    variant: 'banner' | 'embedded';
    state: OfflineCacheBannerState;
}> = ({ onRetry, variant, state }) => {
    const { isBrowserOffline, usingCache, cacheUpdatedAtMs, showBackOnline } = state;
    const isEmbedded = variant === 'embedded';

    if (!isBrowserOffline && !usingCache && !showBackOnline) {
        return null;
    }

    if (showBackOnline && !isBrowserOffline && !usingCache) {
        return (
            <div
                className={
                    isEmbedded
                        ? 'px-3.5 py-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2'
                        : 'no-print mx-4 mt-3 lg:mx-6 px-4 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center justify-between gap-2 shadow-xs'
                }
            >
                <div className="flex items-center gap-2">
                    <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>اتصال برقرار شد — اطلاعات در حال همگام‌سازی با سرور است.</span>
                </div>
            </div>
        );
    }

    const timeLabel = formatCacheTime(cacheUpdatedAtMs);

    return (
        <div
            className={
                isEmbedded
                    ? 'p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300/90 dark:border-amber-800 text-amber-900 dark:text-amber-100 text-xs space-y-2.5'
                    : 'no-print mx-4 mt-3 lg:mx-6 px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-100 text-xs flex flex-wrap items-center justify-between gap-2 shadow-xs'
            }
        >
            <div className="flex items-start gap-2.5">
                <div className="p-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                    {isBrowserOffline ? <WifiOff className="w-4 h-4" /> : <Database className="w-4 h-4" />}
                </div>
                <div className="leading-relaxed">
                    <span className="font-black block">
                        {isBrowserOffline ? 'حالت آفلاین فعال است' : 'نمایش اطلاعات از کش محلی'}
                    </span>
                    <span className="text-[11px] text-amber-800/90 dark:text-amber-200/80 block mt-0.5">
                        اطلاعات ذخیره‌شده در حافظه مرورگر بارگذاری شده‌اند
                        {timeLabel ? ` (آخرین بروزرسانی: ساعت ${timeLabel})` : ''}.
                        امکان ثبت تغییرات تا برقراری ارتباط غیرفعال است.
                    </span>
                </div>
            </div>

            <button
                type="button"
                onClick={onRetry}
                className={
                    isEmbedded
                        ? 'w-full px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 transition'
                        : 'px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] flex items-center gap-1.5 transition shrink-0'
                }
            >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>تلاش مجدد</span>
            </button>
        </div>
    );
};

const OfflineStatusBannerAuto: React.FC<{
    onRetry: () => void;
    variant: 'banner' | 'embedded';
}> = ({ onRetry, variant }) => {
    const state = useOfflineCacheStatus();
    return <OfflineStatusBannerView onRetry={onRetry} variant={variant} state={state} />;
};

const OfflineStatusBanner: React.FC<OfflineStatusBannerProps> = ({
    onRetry,
    variant = 'banner',
    externalState,
}) => {
    if (externalState) {
        return <OfflineStatusBannerView onRetry={onRetry} variant={variant} state={externalState} />;
    }
    return <OfflineStatusBannerAuto onRetry={onRetry} variant={variant} />;
};

export default OfflineStatusBanner;

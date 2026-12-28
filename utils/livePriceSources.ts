import {
    LIVE_PRICE_SNAPSHOT_COUNTS,
    LIVE_PRICE_SNAPSHOT_DATE,
    LIVE_PRICE_SOURCES_SNAPSHOT,
} from '../data/livePriceSourcesSnapshot';
import type { ScrapedCarPrice } from '../types';
import { parseJsonResponse } from './safeJson';
import { syncCollectionToMysql } from '../services/mysqlAppStoreClient';

export type PriceSourceKey =
    | 'khodro45'
    | 'hamrah'
    | 'iranjib'
    | 'karnameh'
    | 'carir'
    | 'z4car'
    | 'pedal'
    | 'bama';

export interface PriceSourceMeta {
    key: PriceSourceKey;
    sourceName: string;
    url: string;
    badgeClass: string;
    activeClass: string;
}

export const PRICE_SOURCES_REGISTRY: PriceSourceMeta[] = [
    {
        key: 'khodro45',
        sourceName: 'خودرو۴۵',
        url: 'https://khodro45.com/pricing/',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
        activeClass: 'bg-emerald-600 text-white border-emerald-600',
    },
    {
        key: 'hamrah',
        sourceName: 'همراه مکانیک',
        url: 'https://www.hamrah-mechanic.com/carprice/',
        badgeClass: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
        activeClass: 'bg-sky-600 text-white border-sky-600',
    },
    {
        key: 'iranjib',
        sourceName: 'ایران جیب',
        url: 'https://www.iranjib.ir/showgroup/45/%D9%82%DB%8C%D9%85%D8%AA-%D8%AE%D9%88%D8%AF%D8%B1%D9%88/',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
        activeClass: 'bg-amber-600 text-white border-amber-600',
    },
    {
        key: 'karnameh',
        sourceName: 'کارنامه',
        url: 'https://karnameh.com/car-price',
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
        activeClass: 'bg-indigo-600 text-white border-indigo-600',
    },
    {
        key: 'carir',
        sourceName: 'car.ir',
        url: 'https://car.ir/prices',
        badgeClass: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800',
        activeClass: 'bg-violet-600 text-white border-violet-600',
    },
    {
        key: 'z4car',
        sourceName: 'z4car',
        url: 'https://z4car.com/price',
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
        activeClass: 'bg-rose-600 text-white border-rose-600',
    },
    {
        key: 'pedal',
        sourceName: 'پدال',
        url: 'https://www.pedal.ir/price/',
        badgeClass: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800',
        activeClass: 'bg-teal-600 text-white border-teal-600',
    },
    {
        key: 'bama',
        sourceName: 'باما',
        url: 'https://bama.ir/price',
        badgeClass: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800',
        activeClass: 'bg-orange-600 text-white border-orange-600',
    },
];

const LIVE_PRICES_STORAGE_KEY = 'autolead_live_price_sources_v1';

interface StoredSourceBucket {
    syncedAt: string;
    items: ScrapedCarPrice[];
}

type StoredPricesMap = Partial<Record<string, StoredSourceBucket>>;

const loadStoredBuckets = (): StoredPricesMap => {
    try {
        const raw = localStorage.getItem(LIVE_PRICES_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};

const saveStoredBuckets = (map: StoredPricesMap): void => {
    try {
        localStorage.setItem(LIVE_PRICES_STORAGE_KEY, JSON.stringify(map));
        const rows = Object.entries(map)
            .filter(([k, v]) => k && v && typeof v === 'object')
            .map(([source_key, bucket]) => ({ source_key, ...(bucket as StoredSourceBucket) }));
        if (rows.length > 0) {
            syncCollectionToMysql('car_live_price_buckets', rows);
        }
    } catch {
        // Ignore storage quota errors
    }
};

let snapshotBySourceCache: Map<string, ScrapedCarPrice[]> | null = null;

const getSnapshotBySource = (): Map<string, ScrapedCarPrice[]> => {
    if (snapshotBySourceCache) return snapshotBySourceCache;
    const map = new Map<string, ScrapedCarPrice[]>();
    for (const p of LIVE_PRICE_SOURCES_SNAPSHOT) {
        const list = map.get(p.source_name);
        if (list) list.push(p);
        else map.set(p.source_name, [p]);
    }
    snapshotBySourceCache = map;
    return map;
};

export const getEffectiveLiveSourcePrices = (): ScrapedCarPrice[] => {
    const buckets = loadStoredBuckets();
    const snapshotBySource = getSnapshotBySource();
    const out: ScrapedCarPrice[] = [];

    for (const meta of PRICE_SOURCES_REGISTRY) {
        const stored = buckets[meta.sourceName];
        if (stored && Array.isArray(stored.items) && stored.items.length > 0) {
            out.push(...stored.items);
        } else {
            const fallback = snapshotBySource.get(meta.sourceName);
            if (fallback) out.push(...fallback);
        }
    }

    return out;
};

export interface SourceSyncStatus {
    key: PriceSourceKey;
    sourceName: string;
    count: number;
    lastSyncedAt: string;
    isLiveSynced: boolean;
}

export const getPriceSourcesSyncStatus = (): SourceSyncStatus[] => {
    const buckets = loadStoredBuckets();
    return PRICE_SOURCES_REGISTRY.map((meta) => {
        const stored = buckets[meta.sourceName];
        if (stored && Array.isArray(stored.items) && stored.items.length > 0) {
            return {
                key: meta.key,
                sourceName: meta.sourceName,
                count: stored.items.length,
                lastSyncedAt: stored.syncedAt,
                isLiveSynced: true,
            };
        }
        return {
            key: meta.key,
            sourceName: meta.sourceName,
            count: LIVE_PRICE_SNAPSHOT_COUNTS[meta.sourceName] || 0,
            lastSyncedAt: LIVE_PRICE_SNAPSHOT_DATE,
            isLiveSynced: false,
        };
    });
};

export const mergeApiAndLiveSourcePrices = (
    apiPrices: ScrapedCarPrice[],
    livePrices: ScrapedCarPrice[]
): ScrapedCarPrice[] => {
    const latest = new Map<string, ScrapedCarPrice>();
    const parseDate = (s: string) => {
        const ms = Date.parse(String(s || '').replace(' ', 'T') + (String(s || '').includes('Z') ? '' : 'Z'));
        return Number.isFinite(ms) ? ms : 0;
    };

    const insert = (p: ScrapedCarPrice) => {
        const key = `${p.model_name.trim()}__${p.source_name.trim()}`;
        const existing = latest.get(key);
        if (!existing || parseDate(p.captured_at) >= parseDate(existing.captured_at)) {
            latest.set(key, p);
        }
    };

    livePrices.forEach(insert);
    apiPrices.forEach(insert);

    return Array.from(latest.values());
};

export interface LiveSyncResult {
    syncedAt: string;
    counts: Record<string, number>;
    errors: Record<string, string>;
    total: number;
}

export const syncLivePriceSources = async (
    source: 'all' | PriceSourceKey = 'all'
): Promise<LiveSyncResult> => {
    const res = await fetch(`/api/prices/sync-sources?source=${encodeURIComponent(source)}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
    });
    const data = await parseJsonResponse(res, 'همگام‌سازی زنده مراجع قیمت');
    const items: ScrapedCarPrice[] = Array.isArray(data.prices) ? data.prices : [];
    const syncedAt: string = data.syncedAt || new Date().toISOString().replace('T', ' ').slice(0, 19);
    const counts: Record<string, number> = data.counts || {};
    const errors: Record<string, string> = data.errors || {};

    const buckets = loadStoredBuckets();
    const grouped = new Map<string, ScrapedCarPrice[]>();
    for (const p of items) {
        const list = grouped.get(p.source_name) || [];
        list.push(p);
        grouped.set(p.source_name, list);
    }

    for (const [sourceName, list] of grouped.entries()) {
        if (list.length > 0) {
            buckets[sourceName] = { syncedAt, items: list };
        }
    }
    saveStoredBuckets(buckets);

    return {
        syncedAt,
        counts,
        errors,
        total: items.length,
    };
};

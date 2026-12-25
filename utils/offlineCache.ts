import { db } from '../services/db';
import type {
    Car,
    CarPrice,
    CarPriceStats,
    CarSaleCondition,
    DealershipInfo,
    MyProfile,
    ScrapedCarPrice,
} from '../types';

const PROFILE_CACHE_KEY = 'autolead_cached_profile_v1';
const SENSITIVE_URL_PATTERNS = [
    '/auth/',
    '/login',
    '/password-reset-requests',
    '/api/health',
    '/api/crm/status',
    '/api/crm/heartbeat',
    '/api/proxy-ai-chat',
    '/settings',
];

let lastServedCacheDispatchMs = 0;
let isCurrentlyUsingOfflineCache = false;

export const isCacheableApiUrl = (url: string): boolean => {
    const lower = String(url || '').toLowerCase();
    if (!lower) return false;
    return !SENSITIVE_URL_PATTERNS.some((pattern) => lower.includes(pattern));
};

export const notifyOfflineCacheUsed = (key: string, updatedAtMs: number): void => {
    isCurrentlyUsingOfflineCache = true;
    if (typeof window === 'undefined') return;
    const now = Date.now();
    // Avoid flooding listeners during parallel initial loads while still updating timestamp
    if (now - lastServedCacheDispatchMs < 250) return;
    lastServedCacheDispatchMs = now;
    window.dispatchEvent(
        new CustomEvent('offline-cache-used', {
            detail: { key, updatedAtMs },
        })
    );
};

export const notifyNetworkReachable = (): void => {
    if (!isCurrentlyUsingOfflineCache) return;
    isCurrentlyUsingOfflineCache = false;
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('offline-cache-online'));
};

export const saveApiCacheEntry = async (key: string, data: unknown): Promise<void> => {
    if (!key) return;
    try {
        await db.offlineApiCache.put({
            key,
            data,
            updatedAtMs: Date.now(),
        });
    } catch (e) {
        console.warn('Offline API cache write failed:', key, e);
    }
};

export const getApiCacheEntry = async <T = unknown>(
    key: string
): Promise<{ data: T; updatedAtMs: number } | null> => {
    if (!key) return null;
    try {
        const entry = await db.offlineApiCache.get(key);
        if (!entry) return null;
        return {
            data: entry.data as T,
            updatedAtMs: entry.updatedAtMs,
        };
    } catch (e) {
        console.warn('Offline API cache read failed:', key, e);
        return null;
    }
};

const createSyntheticJsonResponse = (data: unknown, updatedAtMs: number): Response => {
    return new Response(JSON.stringify(data), {
        status: 200,
        statusText: 'OK (Offline Cache)',
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'X-AutoLead-Cache': 'HIT',
            'X-AutoLead-Cache-Time': String(updatedAtMs),
        },
    });
};

/**
 * Network-first GET fetch with persistent IndexedDB offline cache fallback.
 * Works across HTTPS cloud, localhost, AND plain-HTTP intranet IPs where Service Workers are unavailable.
 */
export const fetchGetWithOfflineCache = async (
    url: string,
    options: RequestInit = {},
    timeoutMs = 25000,
    allowAuthFallback = false
): Promise<Response> => {
    const cacheAllowed = isCacheableApiUrl(url);
    const offlineHint = typeof navigator !== 'undefined' && !navigator.onLine;
    const effectiveTimeout = offlineHint ? Math.min(timeoutMs, 2500) : timeoutMs;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), effectiveTimeout);

    try {
        const response = await fetch(url, {
            ...options,
            method: 'GET',
            signal: options.signal || controller.signal,
        });

        // On gateway/server unavailability errors (or 401/403 when explicitly allowed for public GETs), prefer cached copy
        const shouldFallbackStatus =
            [502, 503, 504].includes(response.status) ||
            (allowAuthFallback && (response.status === 401 || response.status === 403));

        if (!response.ok && shouldFallbackStatus && cacheAllowed) {
            const cached = await getApiCacheEntry(url);
            if (cached) {
                notifyOfflineCacheUsed(url, cached.updatedAtMs);
                return createSyntheticJsonResponse(cached.data, cached.updatedAtMs);
            }
        }

        if (response.ok && response.status !== 204) {
            const fromSwCache = response.headers.get('X-AutoLead-Cache') === 'HIT';
            if (fromSwCache) {
                const swTime = Number(response.headers.get('X-AutoLead-Cache-Time')) || Date.now();
                notifyOfflineCacheUsed(url, swTime);
            } else {
                notifyNetworkReachable();
                if (cacheAllowed) {
                    // Clone and store JSON response asynchronously without blocking caller
                    const clone = response.clone();
                    clone
                        .text()
                        .then((text) => {
                            if (!text || !text.trim()) return;
                            try {
                                const parsed = JSON.parse(text);
                                return saveApiCacheEntry(url, parsed);
                            } catch {
                                // Skip caching non-JSON responses
                            }
                        })
                        .catch(() => {});
                }
            }
        }

        return response;
    } catch (err) {
        if (cacheAllowed) {
            const cached = await getApiCacheEntry(url);
            if (cached) {
                notifyOfflineCacheUsed(url, cached.updatedAtMs);
                return createSyntheticJsonResponse(cached.data, cached.updatedAtMs);
            }
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Cache only non-sensitive profile identity fields for offline cold start.
 */
export const saveCachedProfile = (profile: MyProfile): void => {
    if (!profile || !profile.id) return;
    try {
        const safeProfile: Partial<MyProfile> = {
            id: profile.id,
            username: profile.username,
            full_name: profile.full_name,
            permission_level: profile.permission_level,
            isAdmin: profile.isAdmin,
            register_time: profile.register_time,
            last_update: profile.last_update,
            mobile: profile.mobile,
            email: profile.email,
            mbti: profile.mbti,
            description: profile.description,
            last_login: profile.last_login,
            last_activity: profile.last_activity,
            last_activity_action: profile.last_activity_action,
            birth_date: profile.birth_date,
            whatsapp_apikey: null,
        };
        localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify({ profile: safeProfile, updatedAtMs: Date.now() }));
    } catch {
        // ignore storage quota errors
    }
};

export const loadCachedProfile = (expectedUserId?: string | null): MyProfile | null => {
    try {
        const raw = localStorage.getItem(PROFILE_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        const profile = parsed?.profile as MyProfile | undefined;
        if (!profile || !profile.id) return null;
        if (expectedUserId && String(profile.id) !== String(expectedUserId)) return null;
        return profile;
    } catch {
        return null;
    }
};

export const clearCachedProfile = (): void => {
    try {
        localStorage.removeItem(PROFILE_CACHE_KEY);
    } catch {
        // ignore
    }
};

export interface OfflineCacheStats {
    count: number;
    lastUpdatedMs: number | null;
}

export const getOfflineCacheStats = async (): Promise<OfflineCacheStats> => {
    try {
        const entries = await db.offlineApiCache.toArray();
        let lastUpdatedMs: number | null = null;
        for (const e of entries) {
            if (lastUpdatedMs === null || e.updatedAtMs > lastUpdatedMs) {
                lastUpdatedMs = e.updatedAtMs;
            }
        }
        return { count: entries.length, lastUpdatedMs };
    } catch {
        return { count: 0, lastUpdatedMs: null };
    }
};

export const clearAllOfflineApiCache = async (): Promise<void> => {
    try {
        await db.offlineApiCache.clear();
    } catch (e) {
        console.warn('Could not clear IndexedDB offlineApiCache:', e);
    }
    try {
        if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
            navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_API_CACHE' });
        }
        if (typeof caches !== 'undefined') {
            const names = await caches.keys();
            await Promise.all(
                names
                    .filter((name) => name.includes('-api-'))
                    .map((name) => caches.delete(name))
            );
        }
    } catch (e) {
        console.warn('Could not clear SW API cache:', e);
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('offline-cache-cleared'));
    }
};

export const IMAGE_CACHE_NAME = 'autolead-images-v2';

const warmedImageUrls = new Set<string>();

/**
 * Best-effort pre-warming of car catalog images into Cache Storage so catalog photos
 * remain viewable when offline. Safely ignores failures and caps concurrent work.
 */
export const warmCatalogImagesCache = async (urls: Array<string | null | undefined>, maxUrls = 60): Promise<void> => {
    if (typeof window === 'undefined' || typeof caches === 'undefined') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const unique: string[] = [];
    for (const raw of urls) {
        const trimmed = (raw || '').trim();
        if (!trimmed) continue;
        if (!/^https?:\/\//i.test(trimmed)) continue;
        if (warmedImageUrls.has(trimmed)) continue;
        unique.push(trimmed);
        if (unique.length >= maxUrls) break;
    }

    if (unique.length === 0) return;

    try {
        const cache = await caches.open(IMAGE_CACHE_NAME);
        const batchSize = 4;
        for (let i = 0; i < unique.length; i += batchSize) {
            const batch = unique.slice(i, i + batchSize);
            await Promise.allSettled(
                batch.map(async (url) => {
                    warmedImageUrls.add(url);
                    try {
                        const existing = await cache.match(url);
                        if (existing) return;
                        const isSameOrigin = url.startsWith(window.location.origin);
                        const resp = await fetch(url, isSameOrigin ? { method: 'GET' } : { method: 'GET', mode: 'no-cors' });
                        if (resp && ((resp.ok && resp.status === 200) || resp.type === 'opaque')) {
                            await cache.put(url, resp.clone());
                        }
                    } catch {
                        warmedImageUrls.delete(url);
                    }
                })
            );
        }
    } catch {
        // Ignore Cache API errors (e.g. private browsing restrictions)
    }
};

export const PUBLIC_WEBSITE_SNAPSHOT_KEY = '__public_website_snapshot_v1__';

export interface PublicWebsiteSnapshot {
    dealership: Partial<DealershipInfo>;
    conditions: CarSaleCondition[];
    cars: Car[];
    carPrices: CarPrice[];
    priceStats: CarPriceStats[];
    scrapedPrices: ScrapedCarPrice[];
    updatedAtMs: number;
}

/**
 * Saves a strictly sanitized public website snapshot (never contains auth tokens,
 * API keys, CRM leads, staff users, or private/owner fields) for instant offline access.
 */
export const savePublicWebsiteSnapshot = async (
    snapshot: Omit<PublicWebsiteSnapshot, 'updatedAtMs'>
): Promise<number> => {
    const updatedAtMs = Date.now();
    await saveApiCacheEntry(PUBLIC_WEBSITE_SNAPSHOT_KEY, {
        ...snapshot,
        updatedAtMs,
    });
    return updatedAtMs;
};

export const loadPublicWebsiteSnapshot = async (): Promise<PublicWebsiteSnapshot | null> => {
    const entry = await getApiCacheEntry<PublicWebsiteSnapshot>(PUBLIC_WEBSITE_SNAPSHOT_KEY);
    if (!entry?.data || typeof entry.data !== 'object') return null;
    return {
        dealership: entry.data.dealership || {},
        conditions: Array.isArray(entry.data.conditions) ? entry.data.conditions : [],
        cars: Array.isArray(entry.data.cars) ? entry.data.cars : [],
        carPrices: Array.isArray(entry.data.carPrices) ? entry.data.carPrices : [],
        priceStats: Array.isArray(entry.data.priceStats) ? entry.data.priceStats : [],
        scrapedPrices: Array.isArray(entry.data.scrapedPrices) ? entry.data.scrapedPrices : [],
        updatedAtMs: entry.data.updatedAtMs || entry.updatedAtMs,
    };
};

export const clearPublicWebsiteCache = async (): Promise<void> => {
    try {
        await db.offlineApiCache.delete(PUBLIC_WEBSITE_SNAPSHOT_KEY);
    } catch {
        // ignore
    }
    try {
        if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
            navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_IMAGE_CACHE' });
        }
        if (typeof caches !== 'undefined') {
            await caches.delete(IMAGE_CACHE_NAME);
        }
        warmedImageUrls.clear();
    } catch {
        // ignore
    }
};



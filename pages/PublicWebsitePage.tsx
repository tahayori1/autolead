import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
    getCarCatalogWithCacheInfo,
    getPublicCarPrices,
    getCarPriceStats,
    getPublicConditions,
    getPublicDealershipInfo,
    getScrapedCarPrices,
} from '../services/api';
import {
    clearPublicWebsiteCache,
    loadPublicWebsiteSnapshot,
    notifyOfflineCacheUsed,
    savePublicWebsiteSnapshot,
    warmCatalogImagesCache,
} from '../utils/offlineCache';
import {
    findKermanMotorProduct,
    getBrandPriority,
    mergeWithOfficialKermanMotorCars,
    sortByBrandPriority,
} from '../utils/kermanMotorResources';
import {
    mergeSimilarCarPrices,
    formatTomanCompact,
    formatTomanFull,
    getBrandPriorityRank,
} from '../utils/carPriceMerger';
import {
    getEffectiveLiveSourcePrices,
    getPriceSourcesSyncStatus,
    mergeApiAndLiveSourcePrices,
    syncLivePriceSources,
    type SourceSyncStatus,
} from '../utils/livePriceSources';
import {
    ConditionStatus,
    type Car,
    type CarPrice,
    type CarPriceStats,
    type CarSaleCondition,
    type DealershipInfo,
    type ScrapedCarPrice,
} from '../types';
import OfflineStatusBanner from '../components/OfflineStatusBanner';
import PublicCarDetailModal from '../components/public/PublicCarDetailModal';
import Spinner from '../components/Spinner';
import {
    Boxes,
    Car as CarIcon,
    ChevronDown,
    ChevronUp,
    Clock,
    Database,
    ExternalLink,
    Home,
    Instagram,
    LogIn,
    MapPin,
    Menu,
    Moon,
    Phone,
    RefreshCw,
    Search,
    Send,
    ShieldCheck,
    Smartphone,
    Sun,
    Tag,
    TrendingUp,
    X,
    Youtube,
    MessageCircle,
    AtSign,
    Building2,
    Calendar,
    Palette,
    FileCheck,
    Rotate3d,
    FileText,
    Video,
} from 'lucide-react';

type PublicTab = 'home' | 'inventory' | 'prices' | 'catalog' | 'contact';

interface PublicWebsitePageProps {
    onOpenLogin: () => void;
    isDarkMode: boolean;
    onToggleTheme: () => void;
    isAuthenticated?: boolean;
    onBackToDashboard?: () => void;
}

const normalizeFa = (value?: string | null): string =>
    String(value || '')
        .toLowerCase()
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/\u200c/g, ' ')
        .replace(/[\s\-_/]+/g, ' ')
        .trim();

const formatTomanFromRial = (rial?: number | null): string => {
    if (!rial || !Number.isFinite(rial) || rial <= 0) return '—';
    const toman = Math.round(rial / 10);
    return `${toman.toLocaleString('fa-IR')} تومان`;
};

const formatCurrencyValue = (val?: number | null): string => {
    if (!val || !Number.isFinite(val) || val <= 0) return '—';
    // Heuristic: values >= 1,000,000,000 are typically Rials; otherwise show as Tomans if smaller
    if (val >= 1_000_000_000) {
        return `${Math.round(val / 10).toLocaleString('fa-IR')} تومان`;
    }
    return `${Math.round(val).toLocaleString('fa-IR')} تومان`;
};

const formatTimeFa = (ms: number | null): string => {
    if (!ms) return '';
    try {
        return new Date(ms).toLocaleString('fa-IR', {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return '';
    }
};

const splitPhones = (raw?: string): string[] => {
    if (!raw) return [];
    return raw
        .split(/[,،;\n|/]+/)
        .map((s) => s.trim())
        .filter(Boolean);
};

const isSafeHttpUrl = (url?: string): boolean => {
    if (!url) return false;
    return /^https?:\/\//i.test(url.trim());
};

const STATUS_BADGE_MAP: Record<string, { label: string; cls: string }> = {
    [ConditionStatus.AVAILABLE]: {
        label: 'موجود',
        cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
    },
    [ConditionStatus.CAPACITY_FULL]: {
        label: 'تکمیل ظرفیت',
        cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300',
    },
    [ConditionStatus.SOLD_OUT]: {
        label: 'فروخته شده',
        cls: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
    },
    EXPIRED: {
        label: 'منقضی شده',
        cls: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
    },
};

const PublicWebsitePage: React.FC<PublicWebsitePageProps> = ({
    onOpenLogin,
    isDarkMode,
    onToggleTheme,
    isAuthenticated = false,
    onBackToDashboard,
}) => {
    const [activeTab, setActiveTab] = useState<PublicTab>('home');
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

    const [dealership, setDealership] = useState<Partial<DealershipInfo>>({});
    const [conditions, setConditions] = useState<CarSaleCondition[]>([]);
    const [cars, setCars] = useState<Car[]>([]);
    const [carPrices, setCarPrices] = useState<CarPrice[]>([]);
    const [priceStats, setPriceStats] = useState<CarPriceStats[]>([]);
    const [scrapedPrices, setScrapedPrices] = useState<ScrapedCarPrice[]>([]);

    const [loading, setLoading] = useState(true);
    const [isRevalidating, setIsRevalidating] = useState(false);
    const [refreshingCatalog, setRefreshingCatalog] = useState(false);
    const [clearingCache, setClearingCache] = useState(false);
    const [catalogCacheTime, setCatalogCacheTime] = useState<number | null>(null);
    const [snapshotUpdatedAtMs, setSnapshotUpdatedAtMs] = useState<number | null>(null);
    const [catalogFromCache, setCatalogFromCache] = useState(false);
    const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
    const hasHydratedRef = useRef(false);

    // Filters
    const [inventorySearch, setInventorySearch] = useState('');
    const [inventoryStatusFilter, setInventoryStatusFilter] = useState<'available' | 'all'>('available');
    const [inventorySaleType, setInventorySaleType] = useState('all');

    const [priceSearch, setPriceSearch] = useState('');
    const deferredPriceSearch = useDeferredValue(priceSearch);
    const [priceSection, setPriceSection] = useState<'board' | 'stats' | 'official' | 'sources'>('board');
    const [priceBrandFilter, setPriceBrandFilter] = useState('all');
    const [priceVisibleLimit, setPriceVisibleLimit] = useState(40);
    const [expandedBoardRowId, setExpandedBoardRowId] = useState<string | null>(null);
    const [liveSyncTick, setLiveSyncTick] = useState(0);
    const [syncingLivePrices, setSyncingLivePrices] = useState(false);
    const [liveSyncNotice, setLiveSyncNotice] = useState<{ text: string; isError?: boolean } | null>(null);
    const [sourceSyncStatuses, setSourceSyncStatuses] = useState<SourceSyncStatus[]>(() => getPriceSourcesSyncStatus());

    const [catalogSearch, setCatalogSearch] = useState('');
    const [selectedBrand, setSelectedBrand] = useState('all');
    const [selectedCarModal, setSelectedCarModal] = useState<Car | null>(null);
    const catalogDeepLinkHandledRef = useRef(false);

    useEffect(() => {
        setPriceVisibleLimit(40);
    }, [deferredPriceSearch, priceBrandFilter, priceSection]);

    const loadAllData = useCallback(async (isInitial = false) => {
        if (isInitial) {
            setLoading(true);
            try {
                const cached = await loadPublicWebsiteSnapshot();
                if (cached) {
                    setDealership(cached.dealership);
                    setConditions(cached.conditions);
                    setCars(cached.cars);
                    setCarPrices(cached.carPrices);
                    setPriceStats(cached.priceStats);
                    setScrapedPrices(cached.scrapedPrices);
                    setCatalogCacheTime(cached.updatedAtMs);
                    setSnapshotUpdatedAtMs(cached.updatedAtMs);
                    setCatalogFromCache(typeof navigator !== 'undefined' ? !navigator.onLine : false);
                    hasHydratedRef.current = true;
                    // Paint cached content immediately without blocking behind a spinner
                    setLoading(false);
                    if (typeof navigator !== 'undefined' && !navigator.onLine) {
                        notifyOfflineCacheUsed('__public_website_snapshot_v1__', cached.updatedAtMs);
                    }
                }
            } catch {
                // Ignore IndexedDB read errors and proceed to network
            }
        }

        setIsRevalidating(true);
        const [
            dealershipRes,
            conditionsRes,
            catalogRes,
            pricesRes,
            statsRes,
            scrapedRes,
        ] = await Promise.allSettled([
            getPublicDealershipInfo(),
            getPublicConditions(),
            getCarCatalogWithCacheInfo(false),
            getPublicCarPrices(),
            getCarPriceStats(),
            getScrapedCarPrices(),
        ]);

        let nextDealership: Partial<DealershipInfo> | null = null;
        let nextConditions: CarSaleCondition[] | null = null;
        let nextCars: Car[] | null = null;
        let nextCarPrices: CarPrice[] | null = null;
        let nextPriceStats: CarPriceStats[] | null = null;
        let nextScrapedPrices: ScrapedCarPrice[] | null = null;
        let anySuccess = false;

        if (dealershipRes.status === 'fulfilled' && Object.keys(dealershipRes.value || {}).length > 0) {
            nextDealership = dealershipRes.value;
            setDealership(dealershipRes.value);
            anySuccess = true;
        }
        if (conditionsRes.status === 'fulfilled') {
            nextConditions = conditionsRes.value || [];
            setConditions(nextConditions);
            anySuccess = true;
        }
        if (catalogRes.status === 'fulfilled') {
            nextCars = catalogRes.value.cars || [];
            setCars(nextCars);
            setCatalogCacheTime(catalogRes.value.updatedAtMs);
            setCatalogFromCache(catalogRes.value.fromCache);
            anySuccess = true;
        }
        if (pricesRes.status === 'fulfilled') {
            nextCarPrices = pricesRes.value || [];
            setCarPrices(nextCarPrices);
            anySuccess = true;
        }
        if (statsRes.status === 'fulfilled') {
            nextPriceStats = statsRes.value || [];
            setPriceStats(nextPriceStats);
            anySuccess = true;
        }
        if (scrapedRes.status === 'fulfilled') {
            nextScrapedPrices = scrapedRes.value || [];
            setScrapedPrices(nextScrapedPrices);
            anySuccess = true;
        }

        if (anySuccess) {
            const existing = await loadPublicWebsiteSnapshot();
            const savedAt = await savePublicWebsiteSnapshot({
                dealership: nextDealership ?? existing?.dealership ?? {},
                conditions: nextConditions ?? existing?.conditions ?? [],
                cars: nextCars ?? existing?.cars ?? [],
                carPrices: nextCarPrices ?? existing?.carPrices ?? [],
                priceStats: nextPriceStats ?? existing?.priceStats ?? [],
                scrapedPrices: nextScrapedPrices ?? existing?.scrapedPrices ?? [],
            });
            setSnapshotUpdatedAtMs(savedAt);
            hasHydratedRef.current = true;
        }

        setIsRevalidating(false);
        setLoading(false);
    }, []);

    useEffect(() => {
        void loadAllData(true);
    }, [loadAllData]);

    useEffect(() => {
        const handleRefresh = () => {
            void loadAllData(false);
        };
        window.addEventListener('app-refresh', handleRefresh);
        return () => window.removeEventListener('app-refresh', handleRefresh);
    }, [loadAllData]);

    const handleRefreshCatalog = async () => {
        setRefreshingCatalog(true);
        try {
            const res = await getCarCatalogWithCacheInfo(true);
            setCars(res.cars || []);
            setCatalogCacheTime(res.updatedAtMs);
            setCatalogFromCache(res.fromCache);
            const existing = await loadPublicWebsiteSnapshot();
            if (existing) {
                const savedAt = await savePublicWebsiteSnapshot({
                    dealership: existing.dealership,
                    conditions: existing.conditions,
                    cars: res.cars || [],
                    carPrices: existing.carPrices,
                    priceStats: existing.priceStats,
                    scrapedPrices: existing.scrapedPrices,
                });
                setSnapshotUpdatedAtMs(savedAt);
            }
        } catch {
            // Keep existing cached catalog visible
        } finally {
            setRefreshingCatalog(false);
        }
    };

    const handleClearPublicCache = async () => {
        setClearingCache(true);
        try {
            await clearPublicWebsiteCache();
            setSnapshotUpdatedAtMs(null);
            setCatalogFromCache(false);
            if (typeof navigator === 'undefined' || navigator.onLine) {
                await loadAllData(false);
            }
        } finally {
            setClearingCache(false);
        }
    };

    const handleSyncLiveMarketPrices = async () => {
        setSyncingLivePrices(true);
        setLiveSyncNotice(null);
        try {
            const result = await syncLivePriceSources('all');
            setSourceSyncStatuses(getPriceSourcesSyncStatus());
            setLiveSyncTick((t) => t + 1);
            if (result.total > 0) {
                setLiveSyncNotice({
                    text: `تابلو قیمت‌ها بروز شد (${result.total.toLocaleString('fa-IR')} نرخ زنده از مراجع بازار)`,
                });
            } else {
                setLiveSyncNotice({
                    text: 'نرخ جدیدی دریافت نشد؛ آخرین داده‌های ذخیره‌شده نمایش داده می‌شوند.',
                    isError: true,
                });
            }
        } catch (err: any) {
            setLiveSyncNotice({
                text: err?.message || 'امکان بروزرسانی زنده قیمت‌ها در این لحظه وجود ندارد.',
                isError: true,
            });
        } finally {
            setSyncingLivePrices(false);
        }
    };

    const dealershipName = dealership.dealership_name?.trim() || dealership.company_name?.trim() || 'نمایندگی خودرو';
    const contactPhones = useMemo(() => splitPhones(dealership.contact_phones), [dealership.contact_phones]);
    const mobileNumbers = useMemo(() => splitPhones(dealership.mobile_numbers), [dealership.mobile_numbers]);
    const primaryPhone = contactPhones[0] || mobileNumbers[0] || '';
    const workingHours = dealership.working_hours?.trim() || '';

    const advantagesList = useMemo(() => {
        if (!dealership.competitive_advantages) return [];
        return dealership.competitive_advantages
            .split(/\r?\n|،|;/)
            .map((s) => s.replace(/^[-•*]\s*/, '').trim())
            .filter(Boolean);
    }, [dealership.competitive_advantages]);

    // Unified AutoLead live price pipeline (identical to CarPricesPage)
    const effectiveScrapedPrices = useMemo(() => {
        void liveSyncTick;
        return mergeApiAndLiveSourcePrices(scrapedPrices, getEffectiveLiveSourcePrices());
    }, [scrapedPrices, liveSyncTick]);

    const mergedMarketBoard = useMemo(
        () => mergeSimilarCarPrices(effectiveScrapedPrices),
        [effectiveScrapedPrices]
    );

    // Pre-normalized indexes so row/card lookups never re-run regex normalizeFa() on every render
    const officialPriceIndex = useMemo(() => {
        const list = carPrices.map((item) => ({
            item,
            norm: normalizeFa(item.car_model),
            factoryToman:
                item.factory_price && item.factory_price > 0
                    ? item.factory_price >= 1_000_000_000
                        ? Math.round(item.factory_price / 10)
                        : Math.round(item.factory_price)
                    : 0,
        }));
        const exact = new Map<string, (typeof list)[number]>();
        for (const entry of list) {
            if (entry.norm && !exact.has(entry.norm)) exact.set(entry.norm, entry);
        }
        return { list, exact };
    }, [carPrices]);

    const priceStatsIndex = useMemo(() => {
        const list = priceStats.map((item) => ({ item, norm: normalizeFa(item.model_name) }));
        const exact = new Map<string, CarPriceStats>();
        for (const entry of list) {
            if (entry.norm && !exact.has(entry.norm)) exact.set(entry.norm, entry.item);
        }
        return { list, exact };
    }, [priceStats]);

    const boardSearchIndex = useMemo(
        () =>
            mergedMarketBoard.map((g) => ({
                group: g,
                normName: normalizeFa(g.displayName),
                // searchTokens is already normalized by carPriceMerger; append normalized displayName/brand once
                haystack: `${normalizeFa(g.displayName)} ${normalizeFa(g.brand)} ${g.searchTokens}`,
                factoryToman: (() => {
                    const norm = normalizeFa(g.displayName);
                    if (norm) {
                        const hit =
                            officialPriceIndex.exact.get(norm) ||
                            officialPriceIndex.list.find(
                                (e) => e.norm && (e.norm.includes(norm) || norm.includes(e.norm))
                            );
                        if (hit && hit.factoryToman > 0) return hit.factoryToman;
                    }
                    const factoryQuote = g.allQuotes.find((q) => q.status === 'کارخانه' && q.priceToman > 0);
                    return factoryQuote?.priceToman || 0;
                })(),
            })),
        [mergedMarketBoard, officialPriceIndex]
    );

    const boardFactoryById = useMemo(() => {
        const map = new Map<string, number>();
        for (const entry of boardSearchIndex) {
            map.set(entry.group.id, entry.factoryToman);
        }
        return map;
    }, [boardSearchIndex]);

    const boardBrands = useMemo(() => {
        const set = new Set<string>();
        mergedMarketBoard.forEach((g) => {
            if (g.brand) set.add(g.brand);
        });
        return Array.from(set).sort((a, b) => {
            const ra = getBrandPriorityRank(a);
            const rb = getBrandPriorityRank(b);
            if (ra !== rb) return ra - rb;
            return a.localeCompare(b, 'fa');
        });
    }, [mergedMarketBoard]);

    const lastLiveBoardSyncText = useMemo(() => {
        const times = sourceSyncStatuses
            .map((s) => s.lastSyncedAt)
            .filter(Boolean)
            .sort()
            .reverse();
        return times[0] || '';
    }, [sourceSyncStatuses]);

    // Pre-cached price info resolver (O(1) per card after first lookup)
    const getMatchedPriceInfo = useMemo(() => {
        const cache = new Map<
            string,
            {
                label: string | null;
                marketPriceLabel: string | null;
                factoryPriceLabel: string | null;
                statsRangeLabel: string | null;
            }
        >();
        const boardExact = new Map<string, (typeof boardSearchIndex)[number]>();
        for (const entry of boardSearchIndex) {
            if (entry.normName && !boardExact.has(entry.normName)) {
                boardExact.set(entry.normName, entry);
            }
        }

        return (modelName: string) => {
            const cached = cache.get(modelName);
            if (cached) return cached;

            const target = normalizeFa(modelName);
            if (!target) {
                const empty = { label: null, marketPriceLabel: null, factoryPriceLabel: null, statsRangeLabel: null };
                cache.set(modelName, empty);
                return empty;
            }

            const boardEntry =
                boardExact.get(target) ||
                boardSearchIndex.find(
                    (e) => e.normName && (e.normName.includes(target) || target.includes(e.normName))
                );
            const boardMatch = boardEntry?.group;

            const officialEntry =
                officialPriceIndex.exact.get(target) ||
                officialPriceIndex.list.find(
                    (e) => e.norm && (e.norm.includes(target) || target.includes(e.norm))
                );
            const official = officialEntry?.item;

            const stat =
                priceStatsIndex.exact.get(target) ||
                priceStatsIndex.list.find(
                    (e) => e.norm && (e.norm.includes(target) || target.includes(e.norm))
                )?.item;

            const boardRefToman = boardMatch ? boardMatch.medianToman || boardMatch.avgToman || boardMatch.minToman : 0;

            const marketPriceLabel = boardRefToman > 0
                ? formatTomanFull(boardRefToman)
                : official?.market_price
                ? formatCurrencyValue(official.market_price)
                : stat?.average
                ? formatTomanFromRial(stat.average)
                : null;

            const factoryToman = boardEntry?.factoryToman || officialEntry?.factoryToman || 0;
            const factoryPriceLabel = factoryToman > 0
                ? formatTomanFull(factoryToman)
                : official?.factory_price
                ? formatCurrencyValue(official.factory_price)
                : null;

            const statsRangeLabel =
                boardMatch && boardMatch.minToman > 0 && boardMatch.maxToman > 0
                    ? `${formatTomanCompact(boardMatch.minToman)} تا ${formatTomanCompact(boardMatch.maxToman)}`
                    : stat && stat.minimum > 0 && stat.maximum > 0
                    ? `${Math.round(stat.minimum / 10).toLocaleString('fa-IR')} تا ${Math.round(stat.maximum / 10).toLocaleString('fa-IR')} تومان`
                    : null;

            const result = {
                label: marketPriceLabel || factoryPriceLabel,
                marketPriceLabel,
                factoryPriceLabel,
                statsRangeLabel,
            };
            cache.set(modelName, result);
            return result;
        };
    }, [boardSearchIndex, officialPriceIndex, priceStatsIndex]);

    const displayCars = useMemo(
        () =>
            sortByBrandPriority(
                mergeWithOfficialKermanMotorCars(cars),
                (c) => c.name,
                (c) => c.brand
            ),
        [cars]
    );

    useEffect(() => {
        if (displayCars.length === 0) return;
        void warmCatalogImagesCache(displayCars.map((c) => c.main_image_url).filter(Boolean));
    }, [displayCars]);

    // Auto-open shared catalog deep-link (?catalog=<slug|id|name>)
    useEffect(() => {
        if (catalogDeepLinkHandledRef.current || displayCars.length === 0) return;
        try {
            const param = new URLSearchParams(window.location.search).get('catalog');
            if (!param || !param.trim()) return;
            const raw = param.trim();
            const lower = raw.toLowerCase();
            const norm = normalizeFa(raw);
            const matched =
                displayCars.find((c) => findKermanMotorProduct(c)?.slug.toLowerCase() === lower) ||
                displayCars.find((c) => String(c.id) === raw) ||
                displayCars.find((c) => normalizeFa(c.name) === norm) ||
                displayCars.find((c) => {
                    const n = normalizeFa(c.name);
                    return n && norm && (n.includes(norm) || norm.includes(n));
                });
            if (matched) {
                catalogDeepLinkHandledRef.current = true;
                setActiveTab('catalog');
                setSelectedCarModal(matched);
            }
        } catch {
            // Ignore malformed URLs
        }
    }, [displayCars]);

    const findMatchingCar = useCallback(
        (modelName: string): Car | undefined => {
            const target = normalizeFa(modelName);
            if (!target) return undefined;
            return (
                displayCars.find((c) => normalizeFa(c.name) === target) ||
                displayCars.find((c) => {
                    const n = normalizeFa(c.name);
                    return n && (n.includes(target) || target.includes(n));
                })
            );
        },
        [displayCars]
    );

    const sortedInventory = useMemo(() => {
        return [...conditions].sort((a, b) => {
            const aAvail = a.status === ConditionStatus.AVAILABLE ? 1 : 0;
            const bAvail = b.status === ConditionStatus.AVAILABLE ? 1 : 0;
            if (aAvail !== bAvail) return bAvail - aAvail;
            const pA = getBrandPriority(a.car_model);
            const pB = getBrandPriority(b.car_model);
            if (pA !== pB) return pA - pB;
            return (Number(b.stock_quantity) || 0) - (Number(a.stock_quantity) || 0);
        });
    }, [conditions]);

    const availableInventoryCount = useMemo(
        () => conditions.filter((c) => c.status === ConditionStatus.AVAILABLE).length,
        [conditions]
    );

    const saleTypeOptions = useMemo(() => {
        const set = new Set<string>();
        conditions.forEach((c) => {
            if (c.sale_type) set.add(c.sale_type);
        });
        return Array.from(set);
    }, [conditions]);

    const filteredInventory = useMemo(() => {
        const q = normalizeFa(inventorySearch);
        return sortedInventory.filter((item) => {
            if (inventoryStatusFilter === 'available' && item.status !== ConditionStatus.AVAILABLE) {
                return false;
            }
            if (inventorySaleType !== 'all' && item.sale_type !== inventorySaleType) {
                return false;
            }
            if (q) {
                const hay = normalizeFa(
                    `${item.car_model} ${item.model} ${item.sale_type} ${item.pay_type} ${(item.colors || []).join(' ')}`
                );
                return hay.includes(q);
            }
            return true;
        });
    }, [sortedInventory, inventorySearch, inventoryStatusFilter, inventorySaleType]);

    const brands = useMemo(() => {
        const set = new Set<string>();
        displayCars.forEach((c) => {
            if (c.brand && c.brand.trim()) set.add(c.brand.trim());
        });
        return Array.from(set).sort((a, b) => {
            const pA = getBrandPriority(undefined, a);
            const pB = getBrandPriority(undefined, b);
            if (pA !== pB) return pA - pB;
            return a.localeCompare(b, 'fa');
        });
    }, [displayCars]);

    const filteredCars = useMemo(() => {
        const q = normalizeFa(catalogSearch);
        return displayCars.filter((car) => {
            if (selectedBrand !== 'all' && (car.brand || '').trim() !== selectedBrand) {
                return false;
            }
            if (q) {
                return normalizeFa(`${car.name} ${car.brand} ${car.technical_specs} ${car.comfort_features}`).includes(q);
            }
            return true;
        });
    }, [displayCars, catalogSearch, selectedBrand]);

    const filteredMergedBoard = useMemo(() => {
        if (activeTab !== 'prices' || priceSection !== 'board') return [];
        const q = normalizeFa(deferredPriceSearch);
        const terms = q ? q.split(' ').filter(Boolean) : [];
        return boardSearchIndex
            .filter(({ group: g, haystack }) => {
                if (priceBrandFilter !== 'all' && g.brand !== priceBrandFilter) return false;
                if (terms.length === 0) return true;
                return terms.every((t) => haystack.includes(t));
            })
            .map((e) => e.group);
    }, [activeTab, priceSection, boardSearchIndex, deferredPriceSearch, priceBrandFilter]);

    const filteredStats = useMemo(() => {
        if (activeTab !== 'prices' || priceSection !== 'stats') return [];
        const q = normalizeFa(deferredPriceSearch);
        const list = q ? priceStats.filter((s) => normalizeFa(s.model_name).includes(q)) : priceStats;
        return sortByBrandPriority(list, (s) => s.model_name);
    }, [activeTab, priceSection, priceStats, deferredPriceSearch]);

    const filteredOfficialPrices = useMemo(() => {
        if (activeTab !== 'prices' || priceSection !== 'official') return [];
        const q = normalizeFa(deferredPriceSearch);
        const list = q
            ? carPrices.filter((p) => normalizeFa(`${p.car_model} ${p.price_date}`).includes(q))
            : carPrices;
        return sortByBrandPriority(list, (p) => p.car_model);
    }, [activeTab, priceSection, carPrices, deferredPriceSearch]);

    const filteredScrapedPrices = useMemo(() => {
        if (activeTab !== 'prices' || priceSection !== 'sources') return [];
        const q = normalizeFa(deferredPriceSearch);
        const list = q
            ? effectiveScrapedPrices.filter((p) => normalizeFa(`${p.model_name} ${p.source_name}`).includes(q))
            : effectiveScrapedPrices;
        return sortByBrandPriority(list, (p) => p.model_name);
    }, [activeTab, priceSection, effectiveScrapedPrices, deferredPriceSearch]);

    const navigateTab = (tab: PublicTab) => {
        setActiveTab(tab);
        setMobileMenuOpen(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const handleViewInventoryForCar = (carName: string) => {
        setInventorySearch(carName);
        setInventoryStatusFilter('all');
        navigateTab('inventory');
    };

    const navItems: Array<{ id: PublicTab; label: string; icon: React.ReactNode }> = [
        { id: 'home', label: 'صفحه اصلی', icon: <Home className="w-4 h-4" /> },
        { id: 'inventory', label: 'لیست موجودی', icon: <Boxes className="w-4 h-4" /> },
        { id: 'prices', label: 'قیمت خودروها', icon: <TrendingUp className="w-4 h-4" /> },
        { id: 'catalog', label: 'کاتالوگ خودروها', icon: <CarIcon className="w-4 h-4" /> },
        { id: 'contact', label: 'تماس با ما و ساعات کاری', icon: <Phone className="w-4 h-4" /> },
    ];

    const socialLinks = [
        { label: 'اینستاگرام', url: dealership.instagram_url, icon: <Instagram className="w-4 h-4" />, color: 'hover:border-pink-400 hover:text-pink-600' },
        { label: 'تلگرام', url: dealership.telegram_channel_url, icon: <Send className="w-4 h-4" />, color: 'hover:border-sky-400 hover:text-sky-600' },
        { label: 'واتساپ', url: dealership.whatsapp_channel_url, icon: <MessageCircle className="w-4 h-4" />, color: 'hover:border-emerald-400 hover:text-emerald-600' },
        { label: 'یوتیوب', url: dealership.youtube_url, icon: <Youtube className="w-4 h-4" />, color: 'hover:border-red-400 hover:text-red-600' },
        { label: 'تردز', url: dealership.threads_url, icon: <AtSign className="w-4 h-4" />, color: 'hover:border-slate-500 hover:text-slate-800 dark:hover:text-white' },
    ].filter((s) => isSafeHttpUrl(s.url));

    const renderInventoryCard = (item: CarSaleCondition) => {
        const matchedCar = findMatchingCar(item.car_model);
        const priceInfo = getMatchedPriceInfo(item.car_model);
        const badge = STATUS_BADGE_MAP[item.status] || {
            label: item.status || 'نامشخص',
            cls: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
        };
        const imgUrl = matchedCar?.main_image_url || '';
        const showImg = imgUrl && !failedImages[imgUrl];

        return (
            <div
                key={item.id}
                className="group rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-sky-300 dark:hover:border-sky-700 shadow-xs hover:shadow-md transition-all overflow-hidden flex flex-col"
            >
                <div className="relative aspect-[16/10] bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 overflow-hidden flex items-center justify-center">
                    {showImg ? (
                        <img
                            src={imgUrl}
                            alt={item.car_model}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                            onError={() => setFailedImages((prev) => ({ ...prev, [imgUrl]: true }))}
                        />
                    ) : (
                        <CarIcon className="w-12 h-12 text-slate-300 dark:text-slate-600 stroke-[1.5]" />
                    )}
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold shadow-xs ${badge.cls}`}>
                            {badge.label}
                        </span>
                        {item.stock_quantity > 0 && item.status === ConditionStatus.AVAILABLE && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-900/75 text-white backdrop-blur-xs">
                                {item.stock_quantity.toLocaleString('fa-IR')} دستگاه
                            </span>
                        )}
                    </div>
                    {item.model && (
                        <span className="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded-md text-[10px] font-bold bg-white/90 dark:bg-slate-900/85 text-slate-700 dark:text-slate-200">
                            مدل {item.model}
                        </span>
                    )}
                </div>

                <div className="p-4 flex-1 flex flex-col gap-3">
                    <div>
                        <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white leading-snug line-clamp-1">
                            {item.car_model}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {item.sale_type && (
                                <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-semibold">
                                    {item.sale_type}
                                </span>
                            )}
                            {item.pay_type && (
                                <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-semibold">
                                    {item.pay_type}
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                        {item.colors && item.colors.length > 0 && (
                            <div className="flex items-center gap-1.5 truncate">
                                <Palette className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="truncate">{item.colors.join('، ')}</span>
                            </div>
                        )}
                        {item.delivery_time && (
                            <div className="flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>تحویل: {item.delivery_time}</span>
                            </div>
                        )}
                        {item.document_status && (
                            <div className="flex items-center gap-1.5">
                                <FileCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>وضعیت سند: {item.document_status}</span>
                            </div>
                        )}
                    </div>

                    <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div>
                            <div className="text-[10px] font-semibold text-slate-400">قیمت روز / استعلام</div>
                            <div className="text-xs sm:text-sm font-black text-sky-700 dark:text-sky-400 mt-0.5">
                                {priceInfo.marketPriceLabel || priceInfo.factoryPriceLabel || 'تماس بگیرید'}
                            </div>
                        </div>
                        {matchedCar ? (
                            <button
                                type="button"
                                onClick={() => setSelectedCarModal(matchedCar)}
                                className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/60 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 text-xs font-bold transition shrink-0"
                            >
                                کاتالوگ
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => navigateTab('contact')}
                                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition shrink-0"
                            >
                                تماس
                            </button>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    const renderCatalogCard = (car: Car) => {
        const imgUrl = car.main_image_url || car.front_image_url || '';
        const showImg = imgUrl && !failedImages[imgUrl];
        const priceInfo = getMatchedPriceInfo(car.name);
        const kmResource = findKermanMotorProduct(car);

        return (
            <button
                key={car.id}
                type="button"
                onClick={() => setSelectedCarModal(car)}
                className="group text-right rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 shadow-xs hover:shadow-md transition-all overflow-hidden flex flex-col"
            >
                <div className="relative aspect-[16/10] w-full bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 overflow-hidden flex items-center justify-center">
                    {showImg ? (
                        <img
                            src={imgUrl}
                            alt={car.name}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                            onError={() => setFailedImages((prev) => ({ ...prev, [imgUrl]: true }))}
                        />
                    ) : (
                        <CarIcon className="w-12 h-12 text-slate-300 dark:text-slate-600 stroke-[1.5]" />
                    )}
                    {car.brand && (
                        <span className="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white/90 dark:bg-slate-900/85 text-slate-800 dark:text-slate-100 shadow-xs">
                            {car.brand}
                        </span>
                    )}
                    {kmResource && (kmResource.view360Url || kmResource.catalogLinks.length > 0 || kmResource.videoLinks.length > 0) && (
                        <div className="absolute bottom-2 left-2 flex items-center gap-1">
                            {kmResource.view360Url && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9px] font-black bg-indigo-600/90 text-white backdrop-blur-xs">
                                    <Rotate3d className="w-2.5 h-2.5" /> ۳۶۰°
                                </span>
                            )}
                            {kmResource.catalogLinks.length > 0 && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-sky-600/90 text-white backdrop-blur-xs">
                                    <FileText className="w-2.5 h-2.5" />
                                </span>
                            )}
                            {kmResource.videoLinks.length > 0 && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-rose-600/90 text-white backdrop-blur-xs">
                                    <Video className="w-2.5 h-2.5" /> {kmResource.videoLinks.length}
                                </span>
                            )}
                        </div>
                    )}
                </div>
                <div className="p-4 flex-1 flex flex-col w-full">
                    <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white line-clamp-1">
                        {car.name}
                    </h3>
                    {car.technical_specs && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                            {car.technical_specs}
                        </p>
                    )}
                    <div className="mt-auto pt-3 flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-indigo-600 dark:text-indigo-400 truncate">
                            {priceInfo.label || 'مشاهده مشخصات و گالری'}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-400 group-hover:text-indigo-500 shrink-0">
                            جزئیات ←
                        </span>
                    </div>
                </div>
            </button>
        );
    };

    return (
        <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-vazir" dir="rtl">
            {/* Sticky Header */}
            <header className="sticky top-0 z-40 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 shadow-xs">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
                    {/* Brand */}
                    <button
                        type="button"
                        onClick={() => navigateTab('home')}
                        className="flex items-center gap-2.5 min-w-0 text-right"
                    >
                        {dealership.logo_url && isSafeHttpUrl(dealership.logo_url) && !failedImages[dealership.logo_url] ? (
                            <img
                                src={dealership.logo_url}
                                alt={dealershipName}
                                className="w-10 h-10 rounded-xl object-contain bg-white border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
                                onError={() => setFailedImages((prev) => ({ ...prev, [dealership.logo_url!]: true }))}
                            />
                        ) : (
                            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-sky-600 to-indigo-600 text-white flex items-center justify-center shadow-sm shrink-0">
                                <CarIcon className="w-5 h-5" />
                            </div>
                        )}
                        <div className="min-w-0">
                            <div className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate leading-tight">
                                {dealershipName}
                            </div>
                            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                                {dealership.activity_area || 'فروش خودرو، قیمت روز و کاتالوگ'}
                            </div>
                        </div>
                    </button>

                    {/* Desktop Navigation */}
                    <nav className="hidden lg:flex items-center gap-1">
                        {navItems.map((nav) => {
                            const active = activeTab === nav.id;
                            return (
                                <button
                                    key={nav.id}
                                    type="button"
                                    onClick={() => navigateTab(nav.id)}
                                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${
                                        active
                                            ? 'bg-sky-600 text-white shadow-sm'
                                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    {nav.icon}
                                    <span>{nav.label}</span>
                                </button>
                            );
                        })}
                    </nav>

                    {/* Top Corner Actions: Theme + Login Link */}
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={onToggleTheme}
                            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition"
                            aria-label="تغییر تم روشن یا تاریک"
                        >
                            {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
                        </button>

                        {isAuthenticated && onBackToDashboard ? (
                            <button
                                type="button"
                                onClick={onBackToDashboard}
                                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow-sm transition"
                            >
                                <Home className="w-4 h-4" />
                                <span>بازگشت به پنل</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={onOpenLogin}
                                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-bold shadow-sm transition"
                            >
                                <LogIn className="w-4 h-4" />
                                <span>ورود</span>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => setMobileMenuOpen((v) => !v)}
                            className="lg:hidden p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                            aria-label="منوی سایت"
                        >
                            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                        </button>
                    </div>
                </div>

                {/* Mobile Navigation */}
                {mobileMenuOpen && (
                    <div className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 space-y-1">
                        {navItems.map((nav) => {
                            const active = activeTab === nav.id;
                            return (
                                <button
                                    key={nav.id}
                                    type="button"
                                    onClick={() => navigateTab(nav.id)}
                                    className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-bold transition ${
                                        active
                                            ? 'bg-sky-600 text-white'
                                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    {nav.icon}
                                    <span>{nav.label}</span>
                                </button>
                            );
                        })}
                    </div>
                )}
            </header>

            {/* Offline/Cache Status Banner */}
            <div className="max-w-7xl w-full mx-auto">
                <OfflineStatusBanner onRetry={() => void loadAllData(false)} />
            </div>

            {/* Main Content */}
            <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
                {loading ? (
                    <div className="flex flex-col items-center justify-center py-24 gap-3">
                        <Spinner />
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                            در حال بارگذاری موجودی، قیمت‌ها و کاتالوگ خودروها...
                        </p>
                    </div>
                ) : (
                    <>
                        {/* HOME TAB */}
                        {activeTab === 'home' && (
                            <div className="space-y-10">
                                {/* Hero */}
                                <section className="relative overflow-hidden rounded-3xl bg-gradient-to-l from-slate-900 via-sky-900 to-indigo-900 text-white p-6 sm:p-10 shadow-xl">
                                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(56,189,248,0.22),transparent_50%)]" />
                                    <div className="relative max-w-3xl space-y-4">
                                        <div className="flex flex-wrap items-center gap-2">
                                            {dealership.establishment_year && (
                                                <span className="px-3 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-bold">
                                                    تاسیس {dealership.establishment_year}
                                                </span>
                                            )}
                                            {workingHours && (
                                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-300/30 text-emerald-100 text-[11px] font-bold">
                                                    <Clock className="w-3.5 h-3.5" />
                                                    {workingHours}
                                                </span>
                                            )}
                                        </div>

                                        <h1 className="text-2xl sm:text-4xl font-black leading-tight">
                                            {dealershipName}
                                        </h1>
                                        <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-2xl">
                                            {dealership.description?.trim() ||
                                                'مشاهده لحظه‌ای لیست موجودی خودروها به همراه قیمت روز بازار، مشخصات فنی و کاتالوگ تصویری کامل با قابلیت دسترسی سریع آفلاین.'}
                                        </p>

                                        <div className="flex flex-wrap items-center gap-3 pt-2">
                                            <button
                                                type="button"
                                                onClick={() => navigateTab('inventory')}
                                                className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs sm:text-sm font-black shadow-lg shadow-sky-900/40 transition flex items-center gap-2"
                                            >
                                                <Boxes className="w-4 h-4" />
                                                مشاهده لیست موجودی ({availableInventoryCount.toLocaleString('fa-IR')})
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => navigateTab('catalog')}
                                                className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-white text-xs sm:text-sm font-bold transition flex items-center gap-2"
                                            >
                                                <CarIcon className="w-4 h-4" />
                                                کاتالوگ خودروها ({displayCars.length.toLocaleString('fa-IR')})
                                            </button>
                                            {primaryPhone && (
                                                <a
                                                    href={`tel:${primaryPhone}`}
                                                    className="px-4 py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-300/30 text-emerald-100 text-xs sm:text-sm font-bold transition flex items-center gap-1.5"
                                                >
                                                    <Phone className="w-4 h-4" />
                                                    <span dir="ltr">{primaryPhone}</span>
                                                </a>
                                            )}
                                        </div>
                                    </div>
                                </section>

                                {/* Live Market Price Board Preview (connected to AutoLead's CarPricesPage) */}
                                <section className="space-y-4">
                                    <div className="flex flex-wrap items-end justify-between gap-3">
                                        <div>
                                            <h2 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                <TrendingUp className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                                                تابلو قیمت روز بازار
                                            </h2>
                                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                                متصل به بخش قیمت روز خودرو در اتولید
                                                {lastLiveBoardSyncText ? ` • آخرین بروزرسانی: ${lastLiveBoardSyncText}` : ''}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <button
                                                type="button"
                                                onClick={() => void handleSyncLiveMarketPrices()}
                                                disabled={syncingLivePrices}
                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition disabled:opacity-60"
                                            >
                                                <RefreshCw className={`w-3.5 h-3.5 ${syncingLivePrices ? 'animate-spin' : ''}`} />
                                                بروزرسانی زنده
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setPriceSection('board');
                                                    navigateTab('prices');
                                                }}
                                                className="text-xs sm:text-sm font-bold text-sky-600 dark:text-sky-400 hover:underline"
                                            >
                                                مشاهده کامل تابلو قیمت‌ها ←
                                            </button>
                                        </div>
                                    </div>

                                    {liveSyncNotice && (
                                        <div
                                            className={`px-4 py-2.5 rounded-xl text-xs font-bold border ${
                                                liveSyncNotice.isError
                                                    ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                                                    : 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                                            }`}
                                        >
                                            {liveSyncNotice.text}
                                        </div>
                                    )}

                                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-xs">
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-right text-xs sm:text-sm">
                                                <thead className="bg-slate-100/90 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                                                    <tr>
                                                        <th className="px-4 py-3 font-black">خودرو</th>
                                                        <th className="px-3 py-3 font-black">برند</th>
                                                        <th className="px-3 py-3 font-black">قیمت کارخانه</th>
                                                        <th className="px-3 py-3 font-black">کف بازار</th>
                                                        <th className="px-3 py-3 font-black">میانگین / مرجع</th>
                                                        <th className="px-3 py-3 font-black">سقف بازار</th>
                                                        <th className="px-3 py-3 font-black text-center">مراجع</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                    {mergedMarketBoard.length > 0 ? (
                                                        mergedMarketBoard.slice(0, 10).map((row) => {
                                                            const factoryToman = boardFactoryById.get(row.id) || 0;
                                                            const refToman = row.medianToman || row.avgToman || row.minToman;
                                                            return (
                                                                <tr
                                                                    key={row.id}
                                                                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                                                                >
                                                                    <td className="px-4 py-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                                                        {row.displayName}
                                                                    </td>
                                                                    <td className="px-3 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                                                        {row.brand}
                                                                    </td>
                                                                    <td className="px-3 py-3 text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap">
                                                                        {factoryToman > 0 ? formatTomanFull(factoryToman) : '—'}
                                                                    </td>
                                                                    <td className="px-3 py-3 text-emerald-700 dark:text-emerald-400 font-semibold whitespace-nowrap">
                                                                        {row.minToman > 0 ? formatTomanFull(row.minToman) : '—'}
                                                                    </td>
                                                                    <td className="px-3 py-3 text-sky-700 dark:text-sky-400 font-black whitespace-nowrap">
                                                                        {refToman > 0 ? formatTomanFull(refToman) : '—'}
                                                                    </td>
                                                                    <td className="px-3 py-3 text-rose-700 dark:text-rose-400 font-semibold whitespace-nowrap">
                                                                        {row.maxToman > 0 ? formatTomanFull(row.maxToman) : '—'}
                                                                    </td>
                                                                    <td className="px-3 py-3 text-center text-slate-500 dark:text-slate-400 font-semibold whitespace-nowrap">
                                                                        {row.sourceCount.toLocaleString('fa-IR')}
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })
                                                    ) : (
                                                        <tr>
                                                            <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                                                                در حال دریافت اطلاعات تابلو قیمت روز بازار...
                                                            </td>
                                                        </tr>
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                        {mergedMarketBoard.length > 10 && (
                                            <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between text-xs">
                                                <span className="text-slate-500 dark:text-slate-400">
                                                    نمایش ۱۰ مدل برتر از {mergedMarketBoard.length.toLocaleString('fa-IR')} خودروی فعال در تابلو قیمت
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setPriceSection('board');
                                                        navigateTab('prices');
                                                    }}
                                                    className="font-bold text-sky-600 dark:text-sky-400 hover:underline"
                                                >
                                                    مشاهده همه مدل‌ها ←
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </section>

                                {/* Inventory + Prices Section */}
                                <section className="space-y-4">
                                    <div className="flex flex-wrap items-end justify-between gap-3">
                                        <div>
                                            <h2 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                <Boxes className="w-6 h-6 text-sky-600 dark:text-sky-400" />
                                                لیست موجودی و قیمت روز
                                            </h2>
                                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                                خودروهای موجود نمایندگی به همراه آخرین قیمت بازار و شرایط تحویل
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => navigateTab('inventory')}
                                            className="text-xs sm:text-sm font-bold text-sky-600 dark:text-sky-400 hover:underline"
                                        >
                                            مشاهده همه موجودی‌ها ←
                                        </button>
                                    </div>

                                    {sortedInventory.length > 0 ? (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                                            {sortedInventory.slice(0, 6).map(renderInventoryCard)}
                                        </div>
                                    ) : (
                                        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                                            در حال حاضر موجودی عمومی ثبت نشده است.
                                        </div>
                                    )}
                                </section>

                                {/* Car Catalog Preview */}
                                <section className="space-y-4">
                                    <div className="flex flex-wrap items-end justify-between gap-3">
                                        <div>
                                            <h2 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                <CarIcon className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
                                                کاتالوگ خودروها
                                            </h2>
                                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
                                                <Database className="w-3.5 h-3.5 text-emerald-500" />
                                                اطلاعات و تصاویر کاتالوگ جهت مشاهده آفلاین در مرورگر ذخیره می‌شوند
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => navigateTab('catalog')}
                                            className="text-xs sm:text-sm font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                        >
                                            مشاهده کامل کاتالوگ ←
                                        </button>
                                    </div>

                                    {displayCars.length > 0 ? (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                                            {displayCars.slice(0, 8).map(renderCatalogCard)}
                                        </div>
                                    ) : (
                                        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                                            کاتالوگ خودروها در دسترس نیست.
                                        </div>
                                    )}
                                </section>

                                {/* Advantages + Quick Contact */}
                                <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                                    <div className="lg:col-span-2 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
                                        <h3 className="text-base sm:text-lg font-black flex items-center gap-2">
                                            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                                            چرا {dealershipName}؟
                                        </h3>
                                        {advantagesList.length > 0 ? (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                {advantagesList.map((adv, idx) => (
                                                    <div
                                                        key={idx}
                                                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 border border-slate-100 dark:border-slate-700/60"
                                                    >
                                                        {adv}
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                                شفافیت در قیمت‌گذاری، بررسی دقیق کارشناسی خودرو، تحویل سریع و پشتیبانی کامل پیش و پس از خرید.
                                            </p>
                                        )}
                                    </div>

                                    <div className="rounded-3xl bg-gradient-to-br from-sky-600 to-indigo-700 text-white p-6 flex flex-col justify-between gap-4 shadow-md">
                                        <div className="space-y-3">
                                            <h3 className="text-base font-black flex items-center gap-2">
                                                <Clock className="w-5 h-5" />
                                                ساعات کاری و تماس
                                            </h3>
                                            <p className="text-xs sm:text-sm text-sky-100 whitespace-pre-line leading-relaxed">
                                                {workingHours || 'ساعات کاری نمایندگی در تنظیمات اطلاعات نمایندگی ثبت می‌شود.'}
                                            </p>
                                            {primaryPhone && (
                                                <a
                                                    href={`tel:${primaryPhone}`}
                                                    dir="ltr"
                                                    className="inline-block text-lg font-black tracking-wide hover:underline"
                                                >
                                                    {primaryPhone}
                                                </a>
                                            )}
                                            {dealership.address && (
                                                <p className="text-xs text-sky-100/90 leading-relaxed">
                                                    {dealership.address}
                                                </p>
                                            )}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => navigateTab('contact')}
                                            className="w-full py-2.5 rounded-xl bg-white text-sky-700 hover:bg-sky-50 text-xs sm:text-sm font-black transition"
                                        >
                                            صفحه تماس با ما و نقشه
                                        </button>
                                    </div>
                                </section>
                            </div>
                        )}

                        {/* INVENTORY TAB */}
                        {activeTab === 'inventory' && (
                            <div className="space-y-6">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <h1 className="text-xl sm:text-2xl font-black flex items-center gap-2">
                                            <Boxes className="w-6 h-6 text-sky-600" />
                                            لیست موجودی خودروها
                                        </h1>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                            نمایش {filteredInventory.length.toLocaleString('fa-IR')} مورد از موجودی‌های عمومی به همراه قیمت
                                        </p>
                                    </div>
                                </div>

                                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-3">
                                    <div className="relative">
                                        <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                                        <input
                                            type="text"
                                            value={inventorySearch}
                                            onChange={(e) => setInventorySearch(e.target.value)}
                                            placeholder="جستجوی مدل خودرو، رنگ، نوع فروش..."
                                            className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                                        />
                                    </div>
                                    <select
                                        value={inventoryStatusFilter}
                                        onChange={(e) => setInventoryStatusFilter(e.target.value as 'available' | 'all')}
                                        className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                                    >
                                        <option value="available">فقط موجود</option>
                                        <option value="all">همه وضعیت‌ها</option>
                                    </select>
                                    <select
                                        value={inventorySaleType}
                                        onChange={(e) => setInventorySaleType(e.target.value)}
                                        className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                                    >
                                        <option value="all">همه روش‌های فروش</option>
                                        {saleTypeOptions.map((st) => (
                                            <option key={st} value={st}>
                                                {st}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                {filteredInventory.length > 0 ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                                        {filteredInventory.map(renderInventoryCard)}
                                    </div>
                                ) : (
                                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
                                        خودرویی با این فیلترها پیدا نشد.
                                    </div>
                                )}
                            </div>
                        )}

                        {/* PRICES TAB */}
                        {activeTab === 'prices' && (
                            <div className="space-y-6">
                                <div className="flex flex-wrap items-start sm:items-center justify-between gap-3">
                                    <div>
                                        <h1 className="text-xl sm:text-2xl font-black flex items-center gap-2">
                                            <TrendingUp className="w-6 h-6 text-sky-600" />
                                            تابلو قیمت روز خودروها
                                        </h1>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                            همگام با بخش قیمت روز خودرو در اتولید (ترکیب {effectiveScrapedPrices.length.toLocaleString('fa-IR')} نرخ از مراجع بازار)
                                            {lastLiveBoardSyncText ? ` • آخرین بروزرسانی: ${lastLiveBoardSyncText}` : ''}
                                        </p>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => void handleSyncLiveMarketPrices()}
                                        disabled={syncingLivePrices}
                                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition shrink-0"
                                    >
                                        <RefreshCw className={`w-4 h-4 ${syncingLivePrices ? 'animate-spin' : ''}`} />
                                        بروزرسانی زنده تابلو
                                    </button>
                                </div>

                                {liveSyncNotice && (
                                    <div
                                        className={`px-4 py-2.5 rounded-xl text-xs font-bold border ${
                                            liveSyncNotice.isError
                                                ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
                                                : 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                                        }`}
                                    >
                                        {liveSyncNotice.text}
                                    </div>
                                )}

                                <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
                                    <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
                                        <button
                                            type="button"
                                            onClick={() => setPriceSection('board')}
                                            className={`px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition ${
                                                priceSection === 'board'
                                                    ? 'bg-sky-600 text-white'
                                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                            }`}
                                        >
                                            تابلو قیمت روز ({mergedMarketBoard.length.toLocaleString('fa-IR')})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setPriceSection('stats')}
                                            className={`px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition ${
                                                priceSection === 'stats'
                                                    ? 'bg-sky-600 text-white'
                                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                            }`}
                                        >
                                            میانگین و بازه ({priceStats.length.toLocaleString('fa-IR')})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setPriceSection('official')}
                                            className={`px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition ${
                                                priceSection === 'official'
                                                    ? 'bg-sky-600 text-white'
                                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                            }`}
                                        >
                                            کارخانه و بازار ({carPrices.length.toLocaleString('fa-IR')})
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setPriceSection('sources')}
                                            className={`px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition ${
                                                priceSection === 'sources'
                                                    ? 'bg-sky-600 text-white'
                                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                            }`}
                                        >
                                            منابع بازار ({effectiveScrapedPrices.length.toLocaleString('fa-IR')})
                                        </button>
                                    </div>

                                    <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                                        {priceSection === 'board' && (
                                            <select
                                                value={priceBrandFilter}
                                                onChange={(e) => setPriceBrandFilter(e.target.value)}
                                                className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                                            >
                                                <option value="all">همه برندها</option>
                                                {boardBrands.map((b) => (
                                                    <option key={b} value={b}>
                                                        {b}
                                                    </option>
                                                ))}
                                            </select>
                                        )}
                                        <div className="relative sm:w-64">
                                            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                                            <input
                                                type="text"
                                                value={priceSearch}
                                                onChange={(e) => setPriceSearch(e.target.value)}
                                                placeholder="جستجوی نام خودرو یا برند..."
                                                className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                                            />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
                                    <div className="overflow-x-auto">
                                        {priceSection === 'board' && (
                                            <table className="w-full text-right text-xs sm:text-sm">
                                                <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                                                    <tr>
                                                        <th className="px-4 py-3 font-black">نام خودرو</th>
                                                        <th className="px-3 py-3 font-black">برند</th>
                                                        <th className="px-3 py-3 font-black">قیمت کارخانه</th>
                                                        <th className="px-3 py-3 font-black">کف بازار</th>
                                                        <th className="px-3 py-3 font-black">میانگین / مرجع بازار</th>
                                                        <th className="px-3 py-3 font-black">سقف بازار</th>
                                                        <th className="px-3 py-3 font-black text-center">مراجع</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                    {filteredMergedBoard.length > 0 ? (
                                                        filteredMergedBoard.slice(0, priceVisibleLimit).map((row) => {
                                                            const isExpanded = expandedBoardRowId === row.id;
                                                            const factoryToman = boardFactoryById.get(row.id) || 0;
                                                            const refToman = row.medianToman || row.avgToman || row.minToman;
                                                            return (
                                                                <React.Fragment key={row.id}>
                                                                    <tr
                                                                        onClick={() => setExpandedBoardRowId(isExpanded ? null : row.id)}
                                                                        className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                                                                    >
                                                                        <td className="px-4 py-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                                                            <div className="flex items-center gap-1.5">
                                                                                {isExpanded ? (
                                                                                    <ChevronUp className="w-4 h-4 text-sky-600 shrink-0" />
                                                                                ) : (
                                                                                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                                                                                )}
                                                                                <span>{row.displayName}</span>
                                                                            </div>
                                                                        </td>
                                                                        <td className="px-3 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                                                            {row.brand}
                                                                        </td>
                                                                        <td className="px-3 py-3 text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap">
                                                                            {factoryToman > 0 ? formatTomanFull(factoryToman) : '—'}
                                                                        </td>
                                                                        <td className="px-3 py-3 text-emerald-700 dark:text-emerald-400 font-semibold whitespace-nowrap">
                                                                            {row.minToman > 0 ? formatTomanFull(row.minToman) : '—'}
                                                                        </td>
                                                                        <td className="px-3 py-3 text-sky-700 dark:text-sky-400 font-black whitespace-nowrap">
                                                                            {refToman > 0 ? formatTomanFull(refToman) : '—'}
                                                                        </td>
                                                                        <td className="px-3 py-3 text-rose-700 dark:text-rose-400 font-semibold whitespace-nowrap">
                                                                            {row.maxToman > 0 ? formatTomanFull(row.maxToman) : '—'}
                                                                        </td>
                                                                        <td className="px-3 py-3 text-center text-slate-600 dark:text-slate-300 font-semibold whitespace-nowrap">
                                                                            {row.sourceCount.toLocaleString('fa-IR')} منبع
                                                                        </td>
                                                                    </tr>
                                                                    {isExpanded && (
                                                                        <tr className="bg-slate-50/80 dark:bg-slate-800/40">
                                                                            <td colSpan={7} className="px-4 py-3">
                                                                                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-2">
                                                                                    جزئیات نرخ ثبت‌شده در مراجع برای {row.displayName}:
                                                                                </div>
                                                                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                                                                    {row.allQuotes.map((q, idx) => (
                                                                                        <div
                                                                                            key={`${row.id}_${q.sourceName}_${idx}`}
                                                                                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                                                                                        >
                                                                                            <div className="min-w-0">
                                                                                                <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                                                                                    {q.sourceName}
                                                                                                    {q.year ? ` (${q.year})` : ''}
                                                                                                </div>
                                                                                                <div className="text-[10px] text-slate-400 truncate">
                                                                                                    {q.status || 'بازار'}
                                                                                                </div>
                                                                                            </div>
                                                                                            <div className="font-black text-sky-700 dark:text-sky-400 whitespace-nowrap">
                                                                                                {formatTomanFull(q.priceToman)}
                                                                                            </div>
                                                                                        </div>
                                                                                    ))}
                                                                                </div>
                                                                            </td>
                                                                        </tr>
                                                                    )}
                                                                </React.Fragment>
                                                            );
                                                        })
                                                    ) : (
                                                        <tr>
                                                            <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                                                                خودرویی مطابق جستجو یا فیلتر برند یافت نشد.
                                                            </td>
                                                        </tr>
                                                    )}
                                                </tbody>
                                            </table>
                                        )}

                                        {priceSection === 'stats' && (
                                            <table className="w-full text-right text-xs sm:text-sm">
                                                <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                                                    <tr>
                                                        <th className="px-4 py-3 font-black">نام خودرو</th>
                                                        <th className="px-4 py-3 font-black">کمترین قیمت</th>
                                                        <th className="px-4 py-3 font-black">میانگین</th>
                                                        <th className="px-4 py-3 font-black">بیشترین قیمت</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                    {filteredStats.length > 0 ? (
                                                        filteredStats.slice(0, priceVisibleLimit).map((s) => (
                                                            <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                                                <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">{s.model_name}</td>
                                                                <td className="px-4 py-3 text-emerald-700 dark:text-emerald-400 font-semibold">{formatTomanFromRial(s.minimum)}</td>
                                                                <td className="px-4 py-3 text-sky-700 dark:text-sky-400 font-black">{formatTomanFromRial(s.average)}</td>
                                                                <td className="px-4 py-3 text-rose-700 dark:text-rose-400 font-semibold">{formatTomanFromRial(s.maximum)}</td>
                                                            </tr>
                                                        ))
                                                    ) : (
                                                        <tr>
                                                            <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                                                                اطلاعات قیمتی یافت نشد.
                                                            </td>
                                                        </tr>
                                                    )}
                                                </tbody>
                                            </table>
                                        )}

                                        {priceSection === 'official' && (
                                            <table className="w-full text-right text-xs sm:text-sm">
                                                <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                                                    <tr>
                                                        <th className="px-4 py-3 font-black">نام خودرو</th>
                                                        <th className="px-4 py-3 font-black">تاریخ</th>
                                                        <th className="px-4 py-3 font-black">قیمت کارخانه</th>
                                                        <th className="px-4 py-3 font-black">قیمت بازار</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                    {filteredOfficialPrices.length > 0 ? (
                                                        filteredOfficialPrices.slice(0, priceVisibleLimit).map((p) => (
                                                            <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                                                <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">{p.car_model}</td>
                                                                <td className="px-4 py-3 text-slate-500 dark:text-slate-400">{p.price_date || '—'}</td>
                                                                <td className="px-4 py-3 text-slate-700 dark:text-slate-200 font-semibold">{formatCurrencyValue(p.factory_price)}</td>
                                                                <td className="px-4 py-3 text-sky-700 dark:text-sky-400 font-black">{formatCurrencyValue(p.market_price)}</td>
                                                            </tr>
                                                        ))
                                                    ) : (
                                                        <tr>
                                                            <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                                                                اطلاعات قیمت کارخانه/بازار یافت نشد.
                                                            </td>
                                                        </tr>
                                                    )}
                                                </tbody>
                                            </table>
                                        )}

                                        {priceSection === 'sources' && (
                                            <table className="w-full text-right text-xs sm:text-sm">
                                                <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                                                    <tr>
                                                        <th className="px-4 py-3 font-black">نام خودرو</th>
                                                        <th className="px-4 py-3 font-black">منبع</th>
                                                        <th className="px-4 py-3 font-black">قیمت</th>
                                                        <th className="px-4 py-3 font-black">وضعیت</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                    {filteredScrapedPrices.length > 0 ? (
                                                        filteredScrapedPrices.slice(0, priceVisibleLimit).map((p) => (
                                                            <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                                                <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">{p.model_name}</td>
                                                                <td className="px-4 py-3 text-slate-500 dark:text-slate-400">{p.source_name}</td>
                                                                <td className="px-4 py-3 text-sky-700 dark:text-sky-400 font-black">
                                                                    {p.price_rial > 0 ? formatTomanFromRial(p.price_rial) : p.price_text || '—'}
                                                                </td>
                                                                <td className="px-4 py-3 text-xs text-slate-500">{p.status || '—'}</td>
                                                            </tr>
                                                        ))
                                                    ) : (
                                                        <tr>
                                                            <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                                                                قیمتی از منابع بازار یافت نشد.
                                                            </td>
                                                        </tr>
                                                    )}
                                                </tbody>
                                            </table>
                                        )}
                                    </div>
                                    {(() => {
                                        const totalActive =
                                            priceSection === 'board'
                                                ? filteredMergedBoard.length
                                                : priceSection === 'stats'
                                                ? filteredStats.length
                                                : priceSection === 'official'
                                                ? filteredOfficialPrices.length
                                                : filteredScrapedPrices.length;
                                        if (totalActive <= priceVisibleLimit) return null;
                                        const remaining = totalActive - priceVisibleLimit;
                                        return (
                                            <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                                                <span className="text-slate-500 dark:text-slate-400">
                                                    نمایش {priceVisibleLimit.toLocaleString('fa-IR')} مورد از {totalActive.toLocaleString('fa-IR')} ردیف
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => setPriceVisibleLimit((prev) => prev + 40)}
                                                    className="px-4 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold transition"
                                                >
                                                    نمایش {Math.min(40, remaining).toLocaleString('fa-IR')} مورد بیشتر
                                                </button>
                                            </div>
                                        );
                                    })()}
                                </div>
                            </div>
                        )}

                        {/* CATALOG TAB */}
                        {activeTab === 'catalog' && (
                            <div className="space-y-6">
                                <div className="flex flex-wrap items-start sm:items-center justify-between gap-3">
                                    <div>
                                        <h1 className="text-xl sm:text-2xl font-black flex items-center gap-2">
                                            <CarIcon className="w-6 h-6 text-indigo-600" />
                                            کاتالوگ خودروها
                                        </h1>
                                        <div className="flex flex-wrap items-center gap-2 mt-1.5">
                                            <span
                                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                                    catalogFromCache
                                                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                                                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                                                }`}
                                            >
                                                <Database className="w-3.5 h-3.5" />
                                                {catalogFromCache ? 'بارگذاری از کش آفلاین' : 'کش شده و بروز'}
                                                {catalogCacheTime ? ` (${formatTimeFa(catalogCacheTime)})` : ''}
                                            </span>
                                            <span className="text-xs text-slate-500 dark:text-slate-400">
                                                {filteredCars.length.toLocaleString('fa-IR')} خودرو
                                            </span>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={handleRefreshCatalog}
                                        disabled={refreshingCatalog}
                                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                                    >
                                        <RefreshCw className={`w-4 h-4 ${refreshingCatalog ? 'animate-spin' : ''}`} />
                                        بروزرسانی کاتالوگ
                                    </button>
                                </div>

                                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-3">
                                    <div className="relative md:col-span-2">
                                        <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                                        <input
                                            type="text"
                                            value={catalogSearch}
                                            onChange={(e) => setCatalogSearch(e.target.value)}
                                            placeholder="جستجوی نام خودرو، برند، آپشن یا مشخصات فنی..."
                                            className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                        />
                                    </div>
                                    <select
                                        value={selectedBrand}
                                        onChange={(e) => setSelectedBrand(e.target.value)}
                                        className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    >
                                        <option value="all">همه برندها</option>
                                        {brands.map((b) => (
                                            <option key={b} value={b}>
                                                {b}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                {filteredCars.length > 0 ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                                        {filteredCars.map(renderCatalogCard)}
                                    </div>
                                ) : (
                                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
                                        خودرویی در کاتالوگ مطابق با جستجوی شما یافت نشد.
                                    </div>
                                )}
                            </div>
                        )}

                        {/* CONTACT & WORK HOURS TAB */}
                        {activeTab === 'contact' && (
                            <div className="space-y-6">
                                <div>
                                    <h1 className="text-xl sm:text-2xl font-black flex items-center gap-2">
                                        <Phone className="w-6 h-6 text-sky-600" />
                                        تماس با ما و ساعات کاری
                                    </h1>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                        اطلاعات رسمی بارگذاری‌شده از بخش اطلاعات نمایندگی
                                    </p>
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                                    {/* Dealership Summary */}
                                    <div className="lg:col-span-2 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-xs">
                                        <div className="flex items-start gap-4">
                                            {dealership.logo_url && isSafeHttpUrl(dealership.logo_url) && !failedImages[dealership.logo_url] ? (
                                                <img
                                                    src={dealership.logo_url}
                                                    alt={dealershipName}
                                                    className="w-16 h-16 rounded-2xl object-contain bg-white border border-slate-200 dark:border-slate-700 p-1 shrink-0"
                                                />
                                            ) : (
                                                <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-sky-600 to-indigo-600 text-white flex items-center justify-center shrink-0">
                                                    <Building2 className="w-8 h-8" />
                                                </div>
                                            )}
                                            <div>
                                                <h2 className="text-xl font-black text-slate-900 dark:text-white">
                                                    {dealershipName}
                                                </h2>
                                                {dealership.company_name && dealership.company_name !== dealership.dealership_name && (
                                                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                                                        {dealership.company_name}
                                                    </p>
                                                )}
                                                <div className="flex flex-wrap gap-2 mt-2">
                                                    {dealership.establishment_year && (
                                                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                                                            سال تاسیس: {dealership.establishment_year}
                                                        </span>
                                                    )}
                                                    {dealership.activity_area && (
                                                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                                            {dealership.activity_area}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {dealership.description && (
                                            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                                                {dealership.description}
                                            </p>
                                        )}

                                        {/* Address & Map Buttons */}
                                        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-3">
                                            <div className="flex items-start gap-2.5">
                                                <MapPin className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
                                                <div>
                                                    <div className="text-xs font-bold text-slate-500 dark:text-slate-400">آدرس نمایندگی</div>
                                                    <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 leading-relaxed">
                                                        {dealership.address?.trim() || 'آدرس نمایندگی هنوز در تنظیمات ثبت نشده است.'}
                                                    </p>
                                                </div>
                                            </div>

                                            {(isSafeHttpUrl(dealership.google_maps_url) || isSafeHttpUrl(dealership.neshan_maps_url)) && (
                                                <div className="flex flex-wrap gap-2 pt-1">
                                                    {isSafeHttpUrl(dealership.google_maps_url) && (
                                                        <a
                                                            href={dealership.google_maps_url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold transition"
                                                        >
                                                            <ExternalLink className="w-3.5 h-3.5" />
                                                            مسیریابی با گوگل مپ
                                                        </a>
                                                    )}
                                                    {isSafeHttpUrl(dealership.neshan_maps_url) && (
                                                        <a
                                                            href={dealership.neshan_maps_url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition"
                                                        >
                                                            <ExternalLink className="w-3.5 h-3.5" />
                                                            مسیریابی با نشان
                                                        </a>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        {/* Phones */}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                                                <div className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                                    <Phone className="w-4 h-4 text-sky-600" />
                                                    تلفن‌های تماس
                                                </div>
                                                {contactPhones.length > 0 ? (
                                                    <div className="flex flex-col gap-1.5">
                                                        {contactPhones.map((num, idx) => (
                                                            <a
                                                                key={idx}
                                                                href={`tel:${num}`}
                                                                dir="ltr"
                                                                className="text-right text-sm font-black text-sky-700 dark:text-sky-400 hover:underline"
                                                            >
                                                                {num}
                                                            </a>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <p className="text-xs text-slate-400">ثبت نشده است</p>
                                                )}
                                            </div>

                                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2">
                                                <div className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                                    <Smartphone className="w-4 h-4 text-emerald-600" />
                                                    شماره موبایل‌ها
                                                </div>
                                                {mobileNumbers.length > 0 ? (
                                                    <div className="flex flex-col gap-1.5">
                                                        {mobileNumbers.map((num, idx) => (
                                                            <a
                                                                key={idx}
                                                                href={`tel:${num}`}
                                                                dir="ltr"
                                                                className="text-right text-sm font-black text-emerald-700 dark:text-emerald-400 hover:underline"
                                                            >
                                                                {num}
                                                            </a>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <p className="text-xs text-slate-400">ثبت نشده است</p>
                                                )}
                                            </div>
                                        </div>

                                        {socialLinks.length > 0 && (
                                            <div className="space-y-2">
                                                <div className="text-xs font-black text-slate-700 dark:text-slate-200">
                                                    شبکه‌های اجتماعی
                                                </div>
                                                <div className="flex flex-wrap gap-2">
                                                    {socialLinks.map((soc) => (
                                                        <a
                                                            key={soc.label}
                                                            href={soc.url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition ${soc.color}`}
                                                        >
                                                            {soc.icon}
                                                            {soc.label}
                                                        </a>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Work Hours Card */}
                                    <div className="space-y-5">
                                        <div className="rounded-3xl bg-gradient-to-br from-emerald-600 to-teal-700 text-white p-6 shadow-md space-y-3">
                                            <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center">
                                                <Clock className="w-6 h-6" />
                                            </div>
                                            <h3 className="text-lg font-black">ساعات کاری نمایندگی</h3>
                                            <p className="text-sm text-emerald-50 whitespace-pre-line leading-relaxed font-semibold">
                                                {workingHours || 'ساعات کاری هنوز در بخش تنظیمات ← اطلاعات نمایندگی ثبت نشده است.'}
                                            </p>
                                        </div>

                                        {advantagesList.length > 0 && (
                                            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3">
                                                <h3 className="text-sm font-black flex items-center gap-2">
                                                    <Tag className="w-4 h-4 text-sky-600" />
                                                    مزیت‌های رقابتی
                                                </h3>
                                                <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                                    {advantagesList.map((adv, idx) => (
                                                        <li key={idx} className="flex items-start gap-2">
                                                            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                                                            <span>{adv}</span>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </main>

            {/* Footer */}
            <footer className="mt-12 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 md:grid-cols-3 gap-6 text-xs sm:text-sm">
                    <div className="space-y-2">
                        <div className="text-base font-black text-slate-900 dark:text-white">{dealershipName}</div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            {dealership.address || dealership.description || 'سامانه معرفی موجودی، قیمت روز و کاتالوگ خودروها'}
                        </p>
                    </div>
                    <div className="space-y-2">
                        <div className="font-black text-slate-800 dark:text-slate-200">دسترسی سریع</div>
                        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
                            {navItems.map((nav) => (
                                <button
                                    key={nav.id}
                                    type="button"
                                    onClick={() => navigateTab(nav.id)}
                                    className="hover:text-sky-600 dark:hover:text-sky-400 font-semibold transition"
                                >
                                    {nav.label}
                                </button>
                            ))}
                            <button
                                type="button"
                                onClick={isAuthenticated && onBackToDashboard ? onBackToDashboard : onOpenLogin}
                                className="hover:text-sky-600 dark:hover:text-sky-400 font-bold transition"
                            >
                                {isAuthenticated && onBackToDashboard ? 'بازگشت به پنل مدیریت' : 'ورود به سامانه'}
                            </button>
                        </div>
                    </div>
                    <div className="space-y-2">
                        <div className="font-black text-slate-800 dark:text-slate-200">ساعات کاری و تماس</div>
                        {workingHours && (
                            <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-line">{workingHours}</p>
                        )}
                        {primaryPhone && (
                            <a href={`tel:${primaryPhone}`} dir="ltr" className="inline-block font-black text-sky-600 dark:text-sky-400 hover:underline">
                                {primaryPhone}
                            </a>
                        )}
                        <div className="pt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1">
                                <Database className="w-3.5 h-3.5 text-emerald-500" />
                                {snapshotUpdatedAtMs
                                    ? `ذخیره آفلاین: ${formatTimeFa(snapshotUpdatedAtMs)}`
                                    : 'آماده ذخیره آفلاین'}
                            </span>
                            {isRevalidating && (
                                <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
                                    <RefreshCw className="w-3 h-3 animate-spin" />
                                    همگام‌سازی...
                                </span>
                            )}
                            <button
                                type="button"
                                onClick={handleClearPublicCache}
                                disabled={clearingCache}
                                className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline disabled:opacity-50"
                            >
                                {clearingCache ? 'در حال پاکسازی...' : 'پاکسازی کش آفلاین'}
                            </button>
                        </div>
                    </div>
                </div>
            </footer>

            {/* Car Detail Modal */}
            <PublicCarDetailModal
                car={selectedCarModal}
                matchedPriceLabel={selectedCarModal ? getMatchedPriceInfo(selectedCarModal.name).label : null}
                isAuthenticated={isAuthenticated}
                dealershipName={dealership?.dealership_name}
                onClose={() => {
                    setSelectedCarModal(null);
                    try {
                        const url = new URL(window.location.href);
                        if (url.searchParams.has('catalog')) {
                            url.searchParams.delete('catalog');
                            window.history.replaceState({}, '', url.pathname + url.search + url.hash);
                        }
                    } catch {
                        // Ignore history errors
                    }
                }}
                onViewInventory={handleViewInventoryForCar}
            />
        </div>
    );
};

export default PublicWebsitePage;

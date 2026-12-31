import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
    getPublicCarById,
    getPublicCatalogPage,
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
} from '../utils/offlineCache';
import {
    enrichCarWithKermanMotor,
    findKermanMotorProduct,
    getBrandPriority,
    sortByBrandPriority,
} from '../utils/kermanMotorResources';
import {
    mergeSimilarCarPrices,
    formatTomanCompact,
    formatTomanFull,
    getBrandPriorityRank,
    getPriceInToman,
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
import PublicBlogSection from '../components/public/PublicBlogSection';
import RichDescription from '../components/RichDescription';
import { descriptionHasTable } from '../utils/conditionDescription';
import Spinner from '../components/Spinner';
import {
    BookOpen,
    Boxes,
    Car as CarIcon,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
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

type PublicTab = 'home' | 'inventory' | 'prices' | 'catalog' | 'blog' | 'contact';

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

const parseConditionPriceToman = (raw?: number | string | null): number => {
    if (raw === null || raw === undefined || raw === '') return 0;
    const cleaned = String(raw)
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[^\d.]/g, '');
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num <= 0) return 0;
    // MySQL conditions.initial_deposit is stored in Toman (e.g. 3,600,000,000 = 3.6B Toman, 30,000,000,000 = 30B Toman).
    // Only convert if clearly Rial (>= 150 billion).
    return num >= 150_000_000_000 ? Math.round(num / 10) : Math.round(num);
};

const formatTomanFromRial = (val?: number | null): string => {
    if (!val || !Number.isFinite(val) || val <= 0) return '—';
    // DB prices/car_price_stats/car_price store Toman directly (2B - 50B Toman).
    // Only divide by 10 when value is clearly Rial (>= 150 billion).
    const toman = val >= 150_000_000_000 ? Math.round(val / 10) : Math.round(val);
    return `${toman.toLocaleString('fa-IR')} تومان`;
};

const formatCurrencyValue = (val?: number | string | null): string => {
    const toman = parseConditionPriceToman(val);
    if (!toman) return '—';
    return `${toman.toLocaleString('fa-IR')} تومان`;
};

const isInstallmentOrLeasing = (item: CarSaleCondition): boolean => {
    const text = `${item.sale_type || ''} ${item.pay_type || ''}`;
    return /لیزینگ|اقساط|قسطی|پیش/.test(text);
};

const getConditionTimestampMs = (item: CarSaleCondition): number => {
    const anyItem = item as any;
    const raw = anyItem.updated_at || anyItem.updatedAt || anyItem.created_at || anyItem.createdAt;
    if (!raw) return 0;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : 0;
};

const formatFullPersianDateTime = (ms: number | null): string => {
    if (!ms) return '';
    try {
        return new Date(ms).toLocaleString('fa-IR', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return '';
    }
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
    const [pricesLoading, setPricesLoading] = useState(false);
    const [catalogLoading, setCatalogLoading] = useState(false);
    const [dealershipLoading, setDealershipLoading] = useState(false);
    const [isRevalidating, setIsRevalidating] = useState(false);
    const [refreshingCatalog, setRefreshingCatalog] = useState(false);
    const [clearingCache, setClearingCache] = useState(false);
    const [catalogCacheTime, setCatalogCacheTime] = useState<number | null>(null);
    const [snapshotUpdatedAtMs, setSnapshotUpdatedAtMs] = useState<number | null>(null);
    const [catalogFromCache, setCatalogFromCache] = useState(false);
    const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
    const hasHydratedRef = useRef(false);
    const dealershipLoadedRef = useRef(false);
    const catalogLoadedRef = useRef(false);
    const pricesLoadedRef = useRef(false);
    const loadingPricesRef = useRef(false);
    const loadingCatalogRef = useRef(false);
    const loadingDealershipRef = useRef(false);

    // Filters
    const [inventorySearch, setInventorySearch] = useState('');
    const [inventoryStatusFilter, setInventoryStatusFilter] = useState<'available' | 'all'>('available');
    const [inventorySaleType, setInventorySaleType] = useState('all');
    const [inventoryViewMode, setInventoryViewMode] = useState<'cards' | 'table'>('cards');
    const [expandedConditionId, setExpandedConditionId] = useState<number | null>(null);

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
    const [debouncedCatalogSearch, setDebouncedCatalogSearch] = useState('');
    const [selectedBrand, setSelectedBrand] = useState('all');
    const [catalogPage, setCatalogPage] = useState(1);
    const [catalogTotal, setCatalogTotal] = useState(0);
    const [catalogTotalPages, setCatalogTotalPages] = useState(1);
    const [catalogBrands, setCatalogBrands] = useState<string[]>([]);
    const [selectedCarModal, setSelectedCarModal] = useState<Car | null>(null);
    const [initialBlogParam, setInitialBlogParam] = useState<string | null>(null);
    const catalogDeepLinkHandledRef = useRef(false);

    useEffect(() => {
        const t = setTimeout(() => {
            setDebouncedCatalogSearch(catalogSearch.trim());
            setCatalogPage(1);
        }, 300);
        return () => clearTimeout(t);
    }, [catalogSearch]);

    useEffect(() => {
        setPriceVisibleLimit(40);
    }, [deferredPriceSearch, priceBrandFilter, priceSection]);

    const persistSnapshotPatch = useCallback(
        async (patch: Partial<{
            dealership: Partial<DealershipInfo>;
            conditions: CarSaleCondition[];
            cars: Car[];
            carPrices: CarPrice[];
            priceStats: CarPriceStats[];
            scrapedPrices: ScrapedCarPrice[];
        }>) => {
            try {
                const existing = await loadPublicWebsiteSnapshot();
                const savedAt = await savePublicWebsiteSnapshot({
                    dealership: patch.dealership ?? existing?.dealership ?? {},
                    conditions: patch.conditions ?? existing?.conditions ?? [],
                    cars: patch.cars ?? existing?.cars ?? [],
                    carPrices: patch.carPrices ?? existing?.carPrices ?? [],
                    priceStats: patch.priceStats ?? existing?.priceStats ?? [],
                    scrapedPrices: patch.scrapedPrices ?? existing?.scrapedPrices ?? [],
                });
                setSnapshotUpdatedAtMs(savedAt);
            } catch {
                // Non-critical cache write failure
            }
        },
        []
    );

    // Ultra-fast initial load: fetches ONLY public sales conditions (بخشنامه فروش)
    const loadConditionsOnly = useCallback(
        async (isInitial = false) => {
            if (isInitial) {
                setLoading(true);
                try {
                    const cached = await loadPublicWebsiteSnapshot();
                    if (cached) {
                        if (cached.conditions?.length) {
                            setConditions(cached.conditions);
                        }
                        // Hydrate lightweight cached dealership name/logo for header only (no network request!)
                        if (cached.dealership && Object.keys(cached.dealership).length > 0) {
                            setDealership(cached.dealership);
                        }
                        setSnapshotUpdatedAtMs(cached.updatedAtMs);
                        hasHydratedRef.current = true;
                        setLoading(false);
                        if (typeof navigator !== 'undefined' && !navigator.onLine) {
                            notifyOfflineCacheUsed('__public_website_snapshot_v1__', cached.updatedAtMs);
                            return;
                        }
                    }
                } catch {
                    // Proceed straight to network
                }
            }

            setIsRevalidating(true);
            try {
                const list = await getPublicConditions();
                const nextConditions = Array.isArray(list) ? list : [];
                setConditions(nextConditions);
                hasHydratedRef.current = true;
                void persistSnapshotPatch({ conditions: nextConditions });
            } catch {
                // Keep cached conditions visible if network briefly fails
            } finally {
                setIsRevalidating(false);
                setLoading(false);
            }
        },
        [persistSnapshotPatch]
    );

    const ensureDealershipLoaded = useCallback(
        async (force = false) => {
            if (!force && (dealershipLoadedRef.current || loadingDealershipRef.current)) return;
            loadingDealershipRef.current = true;
            setDealershipLoading(true);
            try {
                if (!force) {
                    const cached = await loadPublicWebsiteSnapshot();
                    if (cached?.dealership && Object.keys(cached.dealership).length > 0) {
                        setDealership(cached.dealership);
                    }
                }
                const info = await getPublicDealershipInfo();
                if (info && Object.keys(info).length > 0) {
                    setDealership(info);
                    dealershipLoadedRef.current = true;
                    void persistSnapshotPatch({ dealership: info });
                }
            } catch {
                // Keep cached dealership info
            } finally {
                loadingDealershipRef.current = false;
                setDealershipLoading(false);
            }
        },
        [persistSnapshotPatch]
    );

    const ensureCatalogLoaded = useCallback(
        async (
            force = false,
            override?: { page?: number; brand?: string; search?: string }
        ) => {
            const targetPage = override?.page ?? catalogPage;
            const targetBrand = override?.brand ?? selectedBrand;
            const targetSearch = override?.search ?? debouncedCatalogSearch;
            if (!force && loadingCatalogRef.current) return;
            loadingCatalogRef.current = true;
            setCatalogLoading(true);
            try {
                const res = await getPublicCatalogPage({
                    page: targetPage,
                    limit: 16,
                    brand: targetBrand,
                    search: targetSearch,
                    forceRefresh: force,
                });
                setCars(res.items);
                setCatalogTotal(res.total);
                setCatalogTotalPages(res.totalPages);
                if (res.brands.length > 0) setCatalogBrands(res.brands);
                setCatalogCacheTime(Date.now());
                setCatalogFromCache(false);
                catalogLoadedRef.current = true;
            } catch {
                // Keep currently displayed catalog page visible
            } finally {
                loadingCatalogRef.current = false;
                setCatalogLoading(false);
            }
        },
        [catalogPage, selectedBrand, debouncedCatalogSearch]
    );

    const openCarDetail = useCallback(async (car: Car) => {
        const enrichedQuick = enrichCarWithKermanMotor(car, false);
        setSelectedCarModal(enrichedQuick);
        if (car.id && car.id > 0) {
            try {
                const full = await getPublicCarById(car.id);
                if (full) {
                    setSelectedCarModal((prev) =>
                        prev && prev.id === full.id ? enrichCarWithKermanMotor(full, false) : prev
                    );
                }
            } catch {
                // Keep quick enriched preview open
            }
        }
    }, []);

    const ensurePricesLoaded = useCallback(
        async (force = false) => {
            if (!force && (pricesLoadedRef.current || loadingPricesRef.current)) return;
            loadingPricesRef.current = true;
            setPricesLoading(true);
            try {
                if (!force) {
                    const cached = await loadPublicWebsiteSnapshot();
                    if (cached) {
                        if (cached.carPrices?.length) setCarPrices(cached.carPrices);
                        if (cached.priceStats?.length) setPriceStats(cached.priceStats);
                        if (cached.scrapedPrices?.length) setScrapedPrices(cached.scrapedPrices);
                    }
                }
                const [pricesRes, statsRes, scrapedRes] = await Promise.allSettled([
                    getPublicCarPrices(),
                    getCarPriceStats(),
                    getScrapedCarPrices(),
                ]);
                const patch: {
                    carPrices?: CarPrice[];
                    priceStats?: CarPriceStats[];
                    scrapedPrices?: ScrapedCarPrice[];
                } = {};
                if (pricesRes.status === 'fulfilled') {
                    patch.carPrices = pricesRes.value || [];
                    setCarPrices(patch.carPrices);
                }
                if (statsRes.status === 'fulfilled') {
                    patch.priceStats = statsRes.value || [];
                    setPriceStats(patch.priceStats);
                }
                if (scrapedRes.status === 'fulfilled') {
                    patch.scrapedPrices = scrapedRes.value || [];
                    setScrapedPrices(patch.scrapedPrices);
                }
                if (Object.keys(patch).length > 0) {
                    pricesLoadedRef.current = true;
                    void persistSnapshotPatch(patch);
                }
            } finally {
                loadingPricesRef.current = false;
                setPricesLoading(false);
            }
        },
        [persistSnapshotPatch]
    );

    const loadAllData = useCallback(
        async (isInitial = false) => {
            if (isInitial) {
                await loadConditionsOnly(true);
                return;
            }
            // Refresh ONLY the section the user is currently viewing
            if (activeTab === 'prices') {
                await ensurePricesLoaded(true);
            } else if (activeTab === 'catalog') {
                await ensureCatalogLoaded(true);
            } else if (activeTab === 'contact') {
                await ensureDealershipLoaded(true);
            } else {
                await loadConditionsOnly(false);
            }
        },
        [activeTab, loadConditionsOnly, ensurePricesLoaded, ensureCatalogLoaded, ensureDealershipLoaded]
    );

    useEffect(() => {
        void loadConditionsOnly(true);
    }, [loadConditionsOnly]);

    // Trigger lazy loads strictly when user opens another section
    useEffect(() => {
        if (activeTab === 'prices') {
            void ensurePricesLoaded(false);
        } else if (activeTab === 'catalog') {
            void ensureCatalogLoaded(false);
        } else if (activeTab === 'contact') {
            void ensureDealershipLoaded(false);
        }
    }, [activeTab, ensurePricesLoaded, ensureCatalogLoaded, ensureDealershipLoaded]);

    // Deep-link handling for ?catalog=... and ?blog=...
    useEffect(() => {
        try {
            const params = new URLSearchParams(window.location.search);
            const blogParam = params.get('blog');
            if (blogParam && blogParam.trim()) {
                setInitialBlogParam(blogParam.trim());
                setActiveTab('blog');
                return;
            }
            const catParam = params.get('catalog');
            if (catParam && catParam.trim()) {
                setActiveTab('catalog');
                if (/^\d+$/.test(catParam.trim())) {
                    void getPublicCarById(Number(catParam.trim())).then((full) => {
                        if (full) setSelectedCarModal(enrichCarWithKermanMotor(full, false));
                    });
                } else {
                    setCatalogSearch(catParam.trim());
                }
            }
        } catch {
            // Ignore malformed URLs
        }
    }, []);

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
            await ensureCatalogLoaded(true);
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

    // Unified AutoLead live price pipeline (computed ONLY when user opens Prices tab)
    const effectiveScrapedPrices = useMemo(() => {
        if (activeTab !== 'prices' && scrapedPrices.length === 0) return [];
        void liveSyncTick;
        return mergeApiAndLiveSourcePrices(scrapedPrices, getEffectiveLiveSourcePrices());
    }, [activeTab, scrapedPrices, liveSyncTick]);

    const mergedMarketBoard = useMemo(
        () => (activeTab === 'prices' && effectiveScrapedPrices.length > 0 ? mergeSimilarCarPrices(effectiveScrapedPrices) : []),
        [activeTab, effectiveScrapedPrices]
    );

    // Pre-normalized indexes so row/card lookups never re-run regex normalizeFa() on every render
    const officialPriceIndex = useMemo(() => {
        const list = carPrices.map((item) => ({
            item,
            norm: normalizeFa(item.car_model),
            factoryToman:
                item.factory_price && item.factory_price > 0
                    ? item.factory_price >= 150_000_000_000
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
                    ? `${formatCurrencyValue(stat.minimum)} تا ${formatCurrencyValue(stat.maximum)}`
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

    const displayCars = cars;

    const carLookupMap = useMemo(() => {
        const map = new Map<string, Car>();
        for (const c of displayCars) {
            const key = normalizeFa(c.name);
            if (key && !map.has(key)) map.set(key, c);
        }
        return map;
    }, [displayCars]);

    const findMatchingCar = useCallback(
        (modelName: string): Car | undefined => {
            const target = normalizeFa(modelName);
            if (!target || displayCars.length === 0) return undefined;
            const exact = carLookupMap.get(target);
            if (exact) return exact;
            return displayCars.find((c) => {
                const n = normalizeFa(c.name);
                return n && (n.includes(target) || target.includes(n));
            });
        },
        [carLookupMap, displayCars]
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

    const conditionsLastUpdatedMs = useMemo(() => {
        let latest = 0;
        for (const c of conditions) {
            const ms = getConditionTimestampMs(c);
            if (ms > latest) latest = ms;
        }
        return latest || snapshotUpdatedAtMs || null;
    }, [conditions, snapshotUpdatedAtMs]);

    const conditionsLastUpdatedLabel = useMemo(
        () => formatFullPersianDateTime(conditionsLastUpdatedMs),
        [conditionsLastUpdatedMs]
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
        return [...catalogBrands].sort((a, b) => {
            const pA = getBrandPriority(undefined, a);
            const pB = getBrandPriority(undefined, b);
            if (pA !== pB) return pA - pB;
            return a.localeCompare(b, 'fa');
        });
    }, [catalogBrands]);

    const filteredCars = displayCars;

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
        { id: 'blog', label: 'وبلاگ', icon: <BookOpen className="w-4 h-4" /> },
        { id: 'contact', label: 'تماس با ما و ساعات کاری', icon: <Phone className="w-4 h-4" /> },
    ];

    const socialLinks = [
        { label: 'اینستاگرام', url: dealership.instagram_url, icon: <Instagram className="w-4 h-4" />, color: 'hover:border-pink-400 hover:text-pink-600' },
        { label: 'تلگرام', url: dealership.telegram_channel_url, icon: <Send className="w-4 h-4" />, color: 'hover:border-sky-400 hover:text-sky-600' },
        { label: 'واتساپ', url: dealership.whatsapp_channel_url, icon: <MessageCircle className="w-4 h-4" />, color: 'hover:border-emerald-400 hover:text-emerald-600' },
        { label: 'یوتیوب', url: dealership.youtube_url, icon: <Youtube className="w-4 h-4" />, color: 'hover:border-red-400 hover:text-red-600' },
        { label: 'تردز', url: dealership.threads_url, icon: <AtSign className="w-4 h-4" />, color: 'hover:border-slate-500 hover:text-slate-800 dark:hover:text-white' },
    ].filter((s) => isSafeHttpUrl(s.url));

    const resolveWorkingImage = (candidates: Array<string | null | undefined>): string => {
        for (const raw of candidates) {
            const url = String(raw || '').trim();
            if (url && /^https?:\/\//i.test(url) && !failedImages[url]) return url;
        }
        return '';
    };

    const renderInventoryCard = (item: CarSaleCondition) => {
        const matchedCar = findMatchingCar(item.car_model);
        const anyItem = item as any;
        const badge = STATUS_BADGE_MAP[item.status] || {
            label: item.status || 'نامشخص',
            cls: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
        };
        const imgUrl = resolveWorkingImage([
            anyItem.image_url,
            anyItem.alt_image_url,
            matchedCar?.main_image_url,
            matchedCar?.front_image_url,
            matchedCar?.side_image_url,
        ]);
        const showImg = Boolean(imgUrl);
        const circularPriceToman = parseConditionPriceToman(item.initial_deposit);
        const isLeasing = isInstallmentOrLeasing(item);
        const itemUpdatedMs = getConditionTimestampMs(item);
        const isExpanded = expandedConditionId === item.id;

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
                            referrerPolicy="no-referrer"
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
                                <span className="truncate">{Array.isArray(item.colors) ? item.colors.join('، ') : item.colors}</span>
                            </div>
                        )}
                        {item.delivery_time && (
                            <div className="flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>تحویل: {item.delivery_time}</span>
                            </div>
                        )}
                        {(item.document_status || (item as any).indeed_status) && (
                            <div className="flex items-center gap-1.5">
                                <FileCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>وضعیت سند: {item.document_status || (item as any).indeed_status}</span>
                            </div>
                        )}
                        {itemUpdatedMs > 0 && (
                            <div className="flex items-center gap-1.5 text-slate-400">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                <span>بروزرسانی: {formatFullPersianDateTime(itemUpdatedMs)}</span>
                            </div>
                        )}
                    </div>

                    {item.descriptions && (
                        <div className="text-[11px]">
                            <button
                                type="button"
                                onClick={() => setExpandedConditionId(isExpanded ? null : item.id)}
                                className="inline-flex items-center gap-1 font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                                <FileText className="w-3.5 h-3.5" />
                                {isExpanded
                                    ? 'بستن توضیحات بخشنامه'
                                    : descriptionHasTable(item.descriptions)
                                    ? 'مشاهده جدول و جزئیات بخشنامه'
                                    : 'مشاهده جزئیات بخشنامه'}
                            </button>
                            {isExpanded && (
                                <div className="mt-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 overflow-x-auto max-h-64">
                                    <RichDescription content={item.descriptions} compact />
                                </div>
                            )}
                        </div>
                    )}

                    <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div>
                            <div className="text-[10px] font-semibold text-slate-400">
                                {isLeasing ? 'پیش‌پرداخت اعلامی بخشنامه' : 'قیمت اعلامی بخشنامه'}
                            </div>
                            <div className="text-xs sm:text-sm font-black text-emerald-700 dark:text-emerald-400 mt-0.5">
                                {circularPriceToman > 0 ? formatTomanFull(circularPriceToman) : 'طبق بخشنامه / تماس'}
                            </div>
                            {circularPriceToman >= 1_000_000_000 && (
                                <div className="text-[10px] font-bold text-slate-400">
                                    ({formatTomanCompact(circularPriceToman)} تومان)
                                </div>
                            )}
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
        const imgUrl = resolveWorkingImage([car.main_image_url, car.front_image_url]);
        const showImg = Boolean(imgUrl);
        const kmResource = findKermanMotorProduct(car);

        return (
            <button
                key={car.id}
                type="button"
                onClick={() => void openCarDetail(car)}
                className="group text-right rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 shadow-xs hover:shadow-md transition-all overflow-hidden flex flex-col"
            >
                <div className="relative aspect-[16/10] w-full bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 overflow-hidden flex items-center justify-center">
                    {showImg ? (
                        <img
                            src={imgUrl}
                            alt={car.name}
                            loading="lazy"
                            referrerPolicy="no-referrer"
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
                        <span className="font-semibold text-indigo-600 dark:text-indigo-400 truncate">
                            مشاهده مشخصات و گالری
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
                            در حال بارگذاری لیست موجودی بخشنامه‌های فروش...
                        </p>
                    </div>
                ) : (
                    <>
                        {/* HOME & INVENTORY TABS — Home shows ONLY & ONLY the Inventory List (بخشنامه فروش) */}
                        {(activeTab === 'home' || activeTab === 'inventory') && (
                            <div className="space-y-5">
                                {/* Header & Last Updated Badge */}
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 shadow-xs">
                                    <div>
                                        <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
                                            <Boxes className="w-6 h-6 text-sky-600 dark:text-sky-400" />
                                            لیست موجودی خودروها (بخشنامه فروش)
                                        </h1>
                                        <div className="flex flex-wrap items-center gap-2.5 mt-2 text-xs text-slate-500 dark:text-slate-400">
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-200/80 dark:border-emerald-800">
                                                {availableInventoryCount.toLocaleString('fa-IR')} موجود از {conditions.length.toLocaleString('fa-IR')} مورد بخشنامه
                                            </span>
                                            {conditionsLastUpdatedLabel && (
                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 font-bold border border-sky-200/80 dark:border-sky-800">
                                                    <Clock className="w-3.5 h-3.5" />
                                                    آخرین بروزرسانی بخشنامه: {conditionsLastUpdatedLabel}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                                            <button
                                                type="button"
                                                onClick={() => setInventoryViewMode('cards')}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                                                    inventoryViewMode === 'cards'
                                                        ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-xs'
                                                        : 'text-slate-600 dark:text-slate-400'
                                                }`}
                                            >
                                                کارتی
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setInventoryViewMode('table')}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                                                    inventoryViewMode === 'table'
                                                        ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-xs'
                                                        : 'text-slate-600 dark:text-slate-400'
                                                }`}
                                            >
                                                جدولی
                                            </button>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => void loadConditionsOnly(false)}
                                            disabled={isRevalidating}
                                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition disabled:opacity-60"
                                        >
                                            <RefreshCw className={`w-3.5 h-3.5 ${isRevalidating ? 'animate-spin' : ''}`} />
                                            بروزرسانی
                                        </button>
                                    </div>
                                </div>

                                {/* Filters */}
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
                                    inventoryViewMode === 'cards' ? (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                                            {filteredInventory.map(renderInventoryCard)}
                                        </div>
                                    ) : (
                                        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-right text-xs sm:text-sm">
                                                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                                                        <tr>
                                                            <th className="px-4 py-3 font-black">مدل خودرو</th>
                                                            <th className="px-3 py-3 font-black">سال</th>
                                                            <th className="px-3 py-3 font-black">نوع فروش</th>
                                                            <th className="px-3 py-3 font-black">رنگ‌ها</th>
                                                            <th className="px-3 py-3 font-black">تحویل</th>
                                                            <th className="px-3 py-3 font-black">قیمت / پیش‌پرداخت بخشنامه (تومان)</th>
                                                            <th className="px-3 py-3 font-black">وضعیت</th>
                                                            <th className="px-3 py-3 font-black">بروزرسانی</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                        {filteredInventory.map((item) => {
                                                            const badge = STATUS_BADGE_MAP[item.status] || {
                                                                label: item.status || 'نامشخص',
                                                                cls: 'bg-slate-100 text-slate-700',
                                                            };
                                                            const priceToman = parseConditionPriceToman(item.initial_deposit);
                                                            const isLeasing = isInstallmentOrLeasing(item);
                                                            const itemMs = getConditionTimestampMs(item);
                                                            const isExpanded = expandedConditionId === item.id;
                                                            return (
                                                                <React.Fragment key={item.id}>
                                                                    <tr
                                                                        onClick={() =>
                                                                            item.descriptions
                                                                                ? setExpandedConditionId(isExpanded ? null : item.id)
                                                                                : undefined
                                                                        }
                                                                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/50 transition ${
                                                                            item.descriptions ? 'cursor-pointer' : ''
                                                                        }`}
                                                                    >
                                                                        <td className="px-4 py-3 font-black text-slate-900 dark:text-white whitespace-nowrap">
                                                                            <div className="flex items-center gap-1.5">
                                                                                {item.descriptions &&
                                                                                    (isExpanded ? (
                                                                                        <ChevronUp className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                                                                                    ) : (
                                                                                        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                                                                    ))}
                                                                                <span>{item.car_model}</span>
                                                                            </div>
                                                                        </td>
                                                                        <td className="px-3 py-3 font-mono text-slate-600 dark:text-slate-300">
                                                                            {item.model || '—'}
                                                                        </td>
                                                                        <td className="px-3 py-3 whitespace-nowrap">
                                                                            <div className="font-bold text-slate-700 dark:text-slate-200">{item.sale_type || '—'}</div>
                                                                            <div className="text-[10px] text-slate-400">{item.pay_type || ''}</div>
                                                                        </td>
                                                                        <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                                                                            {Array.isArray(item.colors) ? item.colors.join('، ') : item.colors || '—'}
                                                                        </td>
                                                                        <td className="px-3 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                                                            {item.delivery_time || '—'}
                                                                        </td>
                                                                        <td className="px-3 py-3 whitespace-nowrap">
                                                                            <div className="font-black text-emerald-700 dark:text-emerald-400">
                                                                                {priceToman > 0 ? formatTomanFull(priceToman) : 'طبق بخشنامه / تماس'}
                                                                            </div>
                                                                            <div className="text-[10px] text-slate-400">
                                                                                {isLeasing ? 'پیش‌پرداخت بخشنامه' : 'قیمت اعلامی بخشنامه'}
                                                                                {priceToman >= 1_000_000_000 ? ` • ${formatTomanCompact(priceToman)}` : ''}
                                                                            </div>
                                                                        </td>
                                                                        <td className="px-3 py-3 whitespace-nowrap">
                                                                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${badge.cls}`}>
                                                                                {badge.label}
                                                                            </span>
                                                                        </td>
                                                                        <td className="px-3 py-3 text-[11px] text-slate-400 whitespace-nowrap">
                                                                            {itemMs > 0 ? formatFullPersianDateTime(itemMs) : '—'}
                                                                        </td>
                                                                    </tr>
                                                                    {isExpanded && item.descriptions && (
                                                                        <tr className="bg-slate-50/80 dark:bg-slate-800/40">
                                                                            <td colSpan={8} className="px-4 py-3">
                                                                                <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 mb-1.5">
                                                                                    متن و جدول بخشنامه ({item.car_model}):
                                                                                </div>
                                                                                <RichDescription content={item.descriptions} compact />
                                                                            </td>
                                                                        </tr>
                                                                    )}
                                                                </React.Fragment>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    )
                                ) : (
                                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
                                        {conditions.length === 0
                                            ? 'در حال حاضر موجودی عمومی ثبت نشده است.'
                                            : 'خودرویی با این فیلترها پیدا نشد.'}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* PRICES TAB (Lazy loaded on demand) */}
                        {activeTab === 'prices' && (
                            <div className="space-y-6">
                                {pricesLoading && scrapedPrices.length === 0 && carPrices.length === 0 && priceStats.length === 0 && (
                                    <div className="flex flex-col items-center justify-center py-12 gap-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                                        <Spinner />
                                        <p className="text-xs font-semibold text-slate-500">در حال بارگذاری قیمت روز خودروها...</p>
                                    </div>
                                )}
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
                                                                    {(() => {
                                                                        const toman = getPriceInToman(p);
                                                                        return toman > 0 ? formatTomanFull(toman) : p.price_text || '—';
                                                                    })()}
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

                        {/* CATALOG TAB (Lazy loaded on demand) */}
                        {activeTab === 'catalog' && (
                            <div className="space-y-6">
                                {catalogLoading && cars.length === 0 && (
                                    <div className="flex flex-col items-center justify-center py-12 gap-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                                        <Spinner />
                                        <p className="text-xs font-semibold text-slate-500">در حال بارگذاری کاتالوگ خودروها...</p>
                                    </div>
                                )}
                                <div className="flex flex-wrap items-start sm:items-center justify-between gap-3">
                                    <div>
                                        <h1 className="text-xl sm:text-2xl font-black flex items-center gap-2">
                                            <CarIcon className="w-6 h-6 text-indigo-600" />
                                            کاتالوگ خودروها
                                        </h1>
                                        <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                                            <span className="tabular-nums">
                                                {catalogTotal.toLocaleString('fa-IR')} خودرو
                                            </span>
                                            {catalogCacheTime && (
                                                <>
                                                    <span aria-hidden="true">·</span>
                                                    <span className="inline-flex items-center gap-1 tabular-nums">
                                                        <Database className="w-3.5 h-3.5 text-emerald-500" />
                                                        بروزرسانی {formatTimeFa(catalogCacheTime)}
                                                    </span>
                                                </>
                                            )}
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={handleRefreshCatalog}
                                        disabled={refreshingCatalog}
                                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition whitespace-nowrap shrink-0"
                                    >
                                        <RefreshCw className={`w-4 h-4 ${refreshingCatalog ? 'animate-spin' : ''}`} />
                                        بروزرسانی کاتالوگ
                                    </button>
                                </div>

                                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-3">
                                    <div className="relative md:col-span-2 min-w-0">
                                        <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        <input
                                            type="text"
                                            value={catalogSearch}
                                            onChange={(e) => setCatalogSearch(e.target.value)}
                                            placeholder="جستجوی نام خودرو، برند یا مشخصات فنی..."
                                            className="w-full min-w-0 min-h-[40px] pr-9 pl-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm leading-normal focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                        />
                                    </div>
                                    <select
                                        value={selectedBrand}
                                        onChange={(e) => {
                                            setSelectedBrand(e.target.value);
                                            setCatalogPage(1);
                                        }}
                                        className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm leading-normal focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                                    <>
                                        <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 ${catalogLoading ? 'opacity-60 transition-opacity' : ''}`}>
                                            {filteredCars.map(renderCatalogCard)}
                                        </div>
                                        {catalogTotalPages > 1 && (
                                            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                                                <button
                                                    type="button"
                                                    disabled={catalogPage <= 1 || catalogLoading}
                                                    onClick={() => {
                                                        setCatalogPage((p) => Math.max(1, p - 1));
                                                        window.scrollTo({ top: 0, behavior: 'smooth' });
                                                    }}
                                                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                                                >
                                                    <ChevronRight className="w-4 h-4" />
                                                    صفحه قبل
                                                </button>
                                                <span className="px-3 text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                                                    صفحه {catalogPage.toLocaleString('fa-IR')} از {catalogTotalPages.toLocaleString('fa-IR')}
                                                </span>
                                                <button
                                                    type="button"
                                                    disabled={catalogPage >= catalogTotalPages || catalogLoading}
                                                    onClick={() => {
                                                        setCatalogPage((p) => Math.min(catalogTotalPages, p + 1));
                                                        window.scrollTo({ top: 0, behavior: 'smooth' });
                                                    }}
                                                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                                                >
                                                    صفحه بعد
                                                    <ChevronLeft className="w-4 h-4" />
                                                </button>
                                            </div>
                                        )}
                                    </>
                                ) : !catalogLoading ? (
                                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
                                        خودرویی در کاتالوگ مطابق با جستجوی شما یافت نشد.
                                    </div>
                                ) : null}
                            </div>
                        )}

                        {/* PUBLIC WORDPRESS BLOG TAB */}
                        {activeTab === 'blog' && (
                            <PublicBlogSection initialPostSlugOrId={initialBlogParam} />
                        )}

                        {/* CONTACT & WORK HOURS TAB (Lazy loaded on demand) */}
                        {activeTab === 'contact' && (
                            <div className="space-y-6">
                                {dealershipLoading && Object.keys(dealership).length === 0 && (
                                    <div className="flex flex-col items-center justify-center py-12 gap-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                                        <Spinner />
                                        <p className="text-xs font-semibold text-slate-500">در حال بارگذاری اطلاعات نمایندگی و تماس...</p>
                                    </div>
                                )}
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

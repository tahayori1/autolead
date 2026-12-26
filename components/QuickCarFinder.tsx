import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import type { ScrapedCarPrice } from '../types';
import {
    mergeSimilarCarPrices,
    filterMergedCars,
    formatTomanCompact,
    formatTomanFull,
    faToEnDigits,
    type MergedCarGroup,
} from '../utils/carPriceMerger';
import { PRICE_SOURCES_REGISTRY } from '../utils/livePriceSources';
import PriceRecommendationPanel from './PriceRecommendationPanel';
import DivarListingDetailModal from './DivarListingDetailModal';
import {
    Search,
    Car,
    Layers,
    MapPin,
    Globe,
    RefreshCw,
    ExternalLink,
    Camera,
    SlidersHorizontal,
    TrendingDown,
    TrendingUp,
    Plus,
    X,
    CheckCircle2,
    AlertCircle,
    ChevronDown,
    Gauge,
    Calendar,
    Sparkles,
    Building2,
    User,
} from 'lucide-react';

interface DivarCity {
    id: string;
    name: string;
    slug: string;
}

interface DivarListing {
    token: string;
    title: string;
    url: string;
    imageUrl: string;
    imageCount: number;
    priceText: string;
    priceToman: number | null;
    mileageText: string;
    mileageKm: number | null;
    isZero: boolean;
    year: string | null;
    city: string;
    district: string;
    sellerInfo: string;
    isShowroom: boolean;
    badge: string;
}

interface DivarStats {
    totalListings: number;
    pricedListings: number;
    cleanListings: number;
    minToman: number;
    maxToman: number;
    avgToman: number;
    medianToman: number;
    p25Toman: number;
    p75Toman: number;
}

interface QuickCarFinderProps {
    prices: ScrapedCarPrice[];
    onSelectApprovedPrice?: (modelName: string, sourceName: string, priceRial: number) => void;
    showToast?: (message: string, type: 'success' | 'error') => void;
}

const POPULAR_CHIPS = [
    'کی ام سی J7',
    'کی ام سی X5',
    'کی ام سی T9',
    'کی ام سی T8',
    'دنا پلاس اتومات',
    'پژو 207 پانوراما',
    'تارا اتومات',
    'شاهین',
    'اطلس',
    'فیدلیتی پرستیژ',
    'دیگنیتی',
    'تیگو 8 پرومکس',
];

const YEAR_OPTIONS = Array.from({ length: 17 }, (_, i) => String(1405 - i)); // 1405..1389

const FALLBACK_CITIES: DivarCity[] = [
    { id: '1', name: 'تهران', slug: 'tehran' },
    { id: '2', name: 'کرج', slug: 'karaj' },
    { id: '3', name: 'مشهد', slug: 'mashhad' },
    { id: '4', name: 'اصفهان', slug: 'isfahan' },
    { id: '6', name: 'شیراز', slug: 'shiraz' },
    { id: '5', name: 'تبریز', slug: 'tabriz' },
    { id: '7', name: 'اهواز', slug: 'ahvaz' },
    { id: '15', name: 'قم', slug: 'qom' },
    { id: '10', name: 'رشت', slug: 'rasht' },
    { id: '13', name: 'کرمان', slug: 'kerman' },
    { id: '14', name: 'یزد', slug: 'yazd' },
];

const getSourceBadgeClass = (sourceName: string): string => {
    const meta = PRICE_SOURCES_REGISTRY.find((m) => m.sourceName === sourceName);
    return (
        meta?.badgeClass ||
        'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
    );
};

const QuickCarFinder: React.FC<QuickCarFinderProps> = ({
    prices,
    onSelectApprovedPrice,
    showToast,
}) => {
    // 1. Merge similar cars across all sources
    const mergedGroups = useMemo(() => mergeSimilarCarPrices(prices), [prices]);

    const availableBrands = useMemo(() => {
        const counts = new Map<string, number>();
        mergedGroups.forEach((g) => counts.set(g.brand, (counts.get(g.brand) || 0) + 1));
        return Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .map(([brand, count]) => ({ brand, count }));
    }, [mergedGroups]);

    const multiSourceCount = useMemo(
        () => mergedGroups.filter((g) => g.sourceCount >= 2).length,
        [mergedGroups]
    );

    // Search & filter state for merged cars
    const [searchQuery, setSearchQuery] = useState('');
    const [brandFilter, setBrandFilter] = useState('all');
    const [minSources, setMinSources] = useState<number>(1);
    const [sortMode, setSortMode] = useState<'sources' | 'cheapest' | 'expensive' | 'name'>('sources');
    const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
    const [selectedYearKey, setSelectedYearKey] = useState<string>('all');

    const filteredGroups = useMemo(() => {
        const list = filterMergedCars(mergedGroups, searchQuery, brandFilter, minSources);
        const sorted = [...list];
        if (sortMode === 'cheapest') {
            sorted.sort((a, b) => a.avgToman - b.avgToman);
        } else if (sortMode === 'expensive') {
            sorted.sort((a, b) => b.avgToman - a.avgToman);
        } else if (sortMode === 'name') {
            sorted.sort((a, b) => a.displayName.localeCompare(b.displayName, 'fa-IR'));
        }
        return sorted;
    }, [mergedGroups, searchQuery, brandFilter, minSources, sortMode]);

    const selectedGroup: MergedCarGroup | null = useMemo(() => {
        if (selectedGroupId) {
            const found = mergedGroups.find((g) => g.id === selectedGroupId);
            if (found) return found;
        }
        return filteredGroups[0] || mergedGroups[0] || null;
    }, [selectedGroupId, mergedGroups, filteredGroups]);

    // Active reference price summary (scoped to selected year pill if chosen)
    const activeRefStats = useMemo(() => {
        if (!selectedGroup) return null;
        if (selectedYearKey !== 'all' && selectedGroup.yearBuckets[selectedYearKey]) {
            const b = selectedGroup.yearBuckets[selectedYearKey];
            return {
                label: selectedYearKey === 'روز' ? 'قیمت روز' : `مدل ${selectedYearKey}`,
                quotes: b.quotes,
                sourceCount: b.sourceCount,
                minToman: b.minToman,
                maxToman: b.maxToman,
                avgToman: b.avgToman,
                medianToman: b.medianToman,
            };
        }
        return {
            label: 'همه سال‌ها',
            quotes: selectedGroup.allQuotes,
            sourceCount: selectedGroup.sourceCount,
            minToman: selectedGroup.minToman,
            maxToman: selectedGroup.maxToman,
            avgToman: selectedGroup.avgToman,
            medianToman: selectedGroup.medianToman,
        };
    }, [selectedGroup, selectedYearKey]);

    // -------------------------------------------------------------------------
    // Divar Live Inquiry State
    // -------------------------------------------------------------------------
    const [divarQuery, setDivarQuery] = useState('');
    const [cities, setCities] = useState<DivarCity[]>(FALLBACK_CITIES);
    const [citiesTotal, setCitiesTotal] = useState(0);
    const [selectedCity, setSelectedCity] = useState<DivarCity | null>(null); // null = کل ایران
    const [cityDropdownOpen, setCityDropdownOpen] = useState(false);
    const [citySearch, setCitySearch] = useState('');
    const cityDropdownRef = useRef<HTMLDivElement | null>(null);

    const [condition, setCondition] = useState<'all' | 'zero' | 'used'>('all');
    const [yearMin, setYearMin] = useState('');
    const [yearMax, setYearMax] = useState('');
    const [mileageMin, setMileageMin] = useState('');
    const [mileageMax, setMileageMax] = useState('');
    const [divarSort, setDivarSort] = useState<'newest' | 'price_asc' | 'price_desc' | 'mileage_asc'>('newest');

    const [divarLoading, setDivarLoading] = useState(false);
    const [divarLoadingMore, setDivarLoadingMore] = useState(false);
    const [divarError, setDivarError] = useState<string | null>(null);
    const [divarListings, setDivarListings] = useState<DivarListing[]>([]);
    const [divarStats, setDivarStats] = useState<DivarStats | null>(null);
    const [divarHasNext, setDivarHasNext] = useState(false);
    const [divarNextPage, setDivarNextPage] = useState(1);
    const [divarFetchedAt, setDivarFetchedAt] = useState('');
    const [divarActiveTitle, setDivarActiveTitle] = useState('');
    const [selectedListingDetail, setSelectedListingDetail] = useState<DivarListing | null>(null);

    // Fetch all Iranian cities once
    useEffect(() => {
        let cancelled = false;
        fetch('/api/divar/cities')
            .then((r) => r.json())
            .then((data) => {
                if (cancelled) return;
                if (Array.isArray(data?.cities) && data.cities.length > 0) {
                    setCities(data.cities);
                    setCitiesTotal(Number(data.total || data.cities.length));
                }
            })
            .catch(() => {
                // Keep fallback list silently
            });
        return () => {
            cancelled = true;
        };
    }, []);

    // Close city dropdown on outside click
    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (cityDropdownRef.current && !cityDropdownRef.current.contains(e.target as Node)) {
                setCityDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const filteredCities = useMemo(() => {
        const q = citySearch.trim().toLowerCase();
        if (!q) return cities.slice(0, 60);
        return cities
            .filter((c) => c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q))
            .slice(0, 60);
    }, [cities, citySearch]);

    const runDivarInquiry = useCallback(
        async (
            overrides?: Partial<{
                q: string;
                cityId: string;
                condition: 'all' | 'zero' | 'used';
                yearMin: string;
                yearMax: string;
                mileageMin: string;
                mileageMax: string;
                page: number;
                append: boolean;
            }>
        ) => {
            const qVal = (overrides?.q ?? divarQuery).trim();
            const cityVal = overrides?.cityId ?? (selectedCity ? selectedCity.id : 'all');
            const condVal = overrides?.condition ?? condition;
            const yMinVal = (overrides?.yearMin ?? yearMin).trim();
            const yMaxVal = (overrides?.yearMax ?? yearMax).trim();
            const mMinVal = condVal === 'zero' ? '' : (overrides?.mileageMin ?? mileageMin).trim();
            const mMaxVal = condVal === 'zero' ? '' : (overrides?.mileageMax ?? mileageMax).trim();
            const pageVal = overrides?.page ?? 1;
            const append = Boolean(overrides?.append);

            if (append) setDivarLoadingMore(true);
            else setDivarLoading(true);
            setDivarError(null);

            try {
                const params = new URLSearchParams();
                if (qVal) params.set('q', qVal);
                params.set('cityId', cityVal);
                params.set('condition', condVal);
                if (yMinVal) params.set('yearMin', faToEnDigits(yMinVal));
                if (yMaxVal) params.set('yearMax', faToEnDigits(yMaxVal));
                if (mMinVal) params.set('mileageMin', faToEnDigits(mMinVal));
                if (mMaxVal) params.set('mileageMax', faToEnDigits(mMaxVal));
                params.set('page', String(pageVal));
                params.set('pages', '2');

                const res = await fetch(`/api/divar/search?${params.toString()}`);
                const data = await res.json();
                if (!res.ok) {
                    throw new Error(data?.error || `خطا در استعلام دیوار (${res.status})`);
                }

                const newListings: DivarListing[] = Array.isArray(data.listings) ? data.listings : [];
                if (append) {
                    setDivarListings((prev) => {
                        const seen = new Set(prev.map((x) => x.token));
                        return [...prev, ...newListings.filter((x) => !seen.has(x.token))];
                    });
                } else {
                    setDivarListings(newListings);
                }
                setDivarStats(data.stats || null);
                setDivarHasNext(Boolean(data.hasNextPage));
                setDivarNextPage(Number(data.nextPage || pageVal + 2));
                setDivarFetchedAt(String(data.fetchedAt || ''));
                setDivarActiveTitle(qVal || 'همه خودروهای سواری');
            } catch (err) {
                const msg = err instanceof Error ? err.message : 'خطا در ارتباط زنده با دیوار';
                setDivarError(msg);
                showToast?.(msg, 'error');
            } finally {
                setDivarLoading(false);
                setDivarLoadingMore(false);
            }
        },
        [divarQuery, selectedCity, condition, yearMin, yearMax, mileageMin, mileageMax, showToast]
    );

    // Sync divarQuery and auto-query when a merged car is selected
    const handleSelectMergedCar = useCallback(
        (group: MergedCarGroup) => {
            setSelectedGroupId(group.id);
            setSelectedYearKey('all');
            setDivarQuery(group.divarQuery);
            setYearMin('');
            setYearMax('');
            setCondition('all');
            setMileageMin('');
            setMileageMax('');
            runDivarInquiry({
                q: group.divarQuery,
                condition: 'all',
                yearMin: '',
                yearMax: '',
                mileageMin: '',
                mileageMax: '',
                page: 1,
                append: false,
            });
        },
        [runDivarInquiry]
    );

    // Initial auto-load for the first merged car once data arrives
    const hasAutoLoadedRef = useRef(false);
    useEffect(() => {
        if (!hasAutoLoadedRef.current && selectedGroup) {
            hasAutoLoadedRef.current = true;
            setDivarQuery(selectedGroup.divarQuery);
            runDivarInquiry({ q: selectedGroup.divarQuery, page: 1 });
        }
    }, [selectedGroup, runDivarInquiry]);

    // Sorted Divar listings
    const sortedDivarListings = useMemo(() => {
        const list = [...divarListings];
        if (divarSort === 'price_asc') {
            list.sort((a, b) => {
                if (!a.priceToman && !b.priceToman) return 0;
                if (!a.priceToman) return 1;
                if (!b.priceToman) return -1;
                return a.priceToman - b.priceToman;
            });
        } else if (divarSort === 'price_desc') {
            list.sort((a, b) => (b.priceToman || 0) - (a.priceToman || 0));
        } else if (divarSort === 'mileage_asc') {
            list.sort((a, b) => {
                if (a.mileageKm === null && b.mileageKm === null) return 0;
                if (a.mileageKm === null) return 1;
                if (b.mileageKm === null) return -1;
                return a.mileageKm - b.mileageKm;
            });
        }
        return list;
    }, [divarListings, divarSort]);

    // Comparison: Divar median vs Reference Sites average
    const divarVsRefDiffPct = useMemo(() => {
        if (!divarStats?.medianToman || !activeRefStats?.avgToman) return null;
        return ((divarStats.medianToman - activeRefStats.avgToman) / activeRefStats.avgToman) * 100;
    }, [divarStats, activeRefStats]);

    const applyYearChip = (yMin: string, yMax: string) => {
        setYearMin(yMin);
        setYearMax(yMax);
        runDivarInquiry({ yearMin: yMin, yearMax: yMax, page: 1 });
    };

    const applyMileageChip = (mMin: string, mMax: string) => {
        setCondition('used');
        setMileageMin(mMin);
        setMileageMax(mMax);
        runDivarInquiry({ condition: 'used', mileageMin: mMin, mileageMax: mMax, page: 1 });
    };

    return (
        <div className="space-y-5">
            {/* Fast Car & Price Search Header */}
            <section className="rounded-3xl border border-indigo-200/80 dark:border-indigo-900/60 bg-gradient-to-br from-white via-indigo-50/40 to-rose-50/30 dark:from-slate-800 dark:via-slate-800 dark:to-slate-900 shadow-sm p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                        <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                            <Sparkles className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                            <span>جستجوی سریع خودرو و استعلام زنده از دیوار</span>
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-bold text-indigo-700 dark:text-indigo-300">
                                {prices.length.toLocaleString('fa-IR')} قیمت خام
                            </span>{' '}
                            از ۸ مرجع قیمت در{' '}
                            <span className="font-bold text-emerald-700 dark:text-emerald-300">
                                {mergedGroups.length.toLocaleString('fa-IR')} خودروی یکتای ادغام‌شده
                            </span>{' '}
                            ({multiSourceCount.toLocaleString('fa-IR')} خودرو با ۲ مرجع یا بیشتر) — همزمان قیمت روز مراجع و آگهی‌های تصویری دیوار را بررسی کنید.
                        </p>
                    </div>
                </div>

                {/* Instant Search Input */}
                <div className="flex flex-col md:flex-row gap-2.5">
                    <div className="relative flex-1">
                        <Search className="w-5 h-5 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="نام خودرو، برند یا مدل را تایپ کنید... (مثلاً: J7، دنا پلاس، 207 پانوراما، تارا، فیدلیتی)"
                            className="w-full pr-11 pl-10 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold text-slate-900 dark:text-white placeholder:font-normal placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none shadow-xs"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                className="absolute left-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
                                title="پاک کردن جستجو"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>

                    <select
                        value={brandFilter}
                        onChange={(e) => setBrandFilter(e.target.value)}
                        className="px-3.5 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                        <option value="all">همه برندها ({mergedGroups.length.toLocaleString('fa-IR')})</option>
                        {availableBrands.map(({ brand, count }) => (
                            <option key={brand} value={brand}>
                                {brand} ({count.toLocaleString('fa-IR')})
                            </option>
                        ))}
                    </select>

                    <button
                        type="button"
                        onClick={() => setMinSources((prev) => (prev >= 2 ? 1 : 2))}
                        className={`px-3.5 py-3 rounded-2xl border text-xs font-black flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
                            minSources >= 2
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                    >
                        <Layers className="w-4 h-4" />
                        <span>فقط ادغام‌شده (۲+ مرجع)</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            const q = searchQuery.trim() || divarQuery.trim();
                            if (!q) return;
                            setDivarQuery(q);
                            runDivarInquiry({ q, page: 1 });
                        }}
                        className="px-4 py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center justify-center gap-1.5 whitespace-nowrap shadow-sm transition cursor-pointer"
                    >
                        <Search className="w-4 h-4" />
                        <span>استعلام مستقیم در دیوار</span>
                    </button>
                </div>

                {/* Quick popular model chips */}
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 ml-1">
                        پرجستجو:
                    </span>
                    {POPULAR_CHIPS.map((chip) => (
                        <button
                            key={chip}
                            type="button"
                            onClick={() => {
                                setSearchQuery(chip);
                                const matches = filterMergedCars(mergedGroups, chip);
                                if (matches[0]) {
                                    handleSelectMergedCar(matches[0]);
                                } else {
                                    setDivarQuery(chip);
                                    runDivarInquiry({ q: chip, page: 1 });
                                }
                            }}
                            className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 transition cursor-pointer"
                        >
                            {chip}
                        </button>
                    ))}
                </div>
            </section>

            {/* Split Master-Detail Workspace */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                {/* RIGHT COLUMN: Merged Cars Results List */}
                <aside className="xl:col-span-4 rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 shadow-sm overflow-hidden flex flex-col">
                    <div className="p-3.5 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900/40">
                        <span className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                            <Car className="w-4 h-4 text-indigo-500" />
                            خودروهای ادغام‌شده ({filteredGroups.length.toLocaleString('fa-IR')})
                        </span>
                        <select
                            value={sortMode}
                            onChange={(e) => setSortMode(e.target.value as any)}
                            className="text-[11px] font-bold px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none"
                        >
                            <option value="sources">بیشترین مرجع</option>
                            <option value="cheapest">ارزان‌ترین</option>
                            <option value="expensive">گران‌ترین</option>
                            <option value="name">الفبا</option>
                        </select>
                    </div>

                    <div className="max-h-[760px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700/60">
                        {filteredGroups.length === 0 ? (
                            <div className="p-6 text-center space-y-2">
                                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                                    مدلی با این عبارت در فهرست مراجع یافت نشد.
                                </p>
                                {searchQuery.trim() && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setDivarQuery(searchQuery.trim());
                                            runDivarInquiry({ q: searchQuery.trim(), page: 1 });
                                        }}
                                        className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition cursor-pointer"
                                    >
                                        جستجوی «{searchQuery.trim()}» در دیوار
                                    </button>
                                )}
                            </div>
                        ) : (
                            filteredGroups.slice(0, 80).map((group) => {
                                const isActive = selectedGroup?.id === group.id;
                                return (
                                    <button
                                        key={group.id}
                                        type="button"
                                        onClick={() => handleSelectMergedCar(group)}
                                        className={`w-full text-right p-3.5 transition cursor-pointer flex flex-col gap-1.5 ${
                                            isActive
                                                ? 'bg-indigo-50 dark:bg-indigo-950/50 border-r-4 border-indigo-600'
                                                : 'hover:bg-slate-50 dark:hover:bg-slate-700/40'
                                        }`}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                                                    {group.displayName}
                                                </div>
                                                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                                                    <span>{group.brand}</span>
                                                    {group.rawVariantCount > group.sourceCount && (
                                                        <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-bold">
                                                            {group.rawVariantCount.toLocaleString('fa-IR')} ردیف ادغام‌شده
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                            <span
                                                className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                                    group.sourceCount >= 4
                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                                                        : group.sourceCount >= 2
                                                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800'
                                                        : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-700 dark:text-slate-300 dark:border-slate-600'
                                                }`}
                                            >
                                                {group.sourceCount.toLocaleString('fa-IR')} مرجع
                                            </span>
                                        </div>

                                        <div className="flex items-center justify-between gap-2 text-[11px]">
                                            <span className="font-black text-slate-800 dark:text-slate-100 font-mono">
                                                {group.minToman === group.maxToman
                                                    ? `${formatTomanCompact(group.avgToman)} تومان`
                                                    : `${formatTomanCompact(group.minToman)} تا ${formatTomanCompact(group.maxToman)}`}
                                            </span>
                                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                                میانگین {formatTomanCompact(group.avgToman)}
                                            </span>
                                        </div>
                                    </button>
                                );
                            })
                        )}
                        {filteredGroups.length > 80 && (
                            <div className="p-3 text-center text-[11px] font-bold text-slate-400">
                                برای دیدن نتایج بیشتر نام خودرو را دقیق‌تر جستجو کنید ({filteredGroups.length.toLocaleString('fa-IR')} مورد).
                            </div>
                        )}
                    </div>
                </aside>

                {/* LEFT COLUMN: Merged Detail Card + Full Divar Live Listings Tool */}
                <div className="xl:col-span-8 space-y-5 min-w-0">
                    {/* A. Merged Reference Sources Price Breakdown */}
                    {selectedGroup && activeRefStats && (
                        <section className="rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 shadow-sm p-4 sm:p-5 space-y-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                                            {selectedGroup.displayName}
                                        </h3>
                                        <span className="px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] font-black">
                                            {selectedGroup.brand}
                                        </span>
                                        <span className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-black">
                                            {activeRefStats.sourceCount.toLocaleString('fa-IR')} مرجع ادغام‌شده
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                                        تمام قیمت‌های نمایش داده‌شده از مراجع مختلف به واحد واحد <strong>تومان</strong> تبدیل و بر اساس نام مدل یکپارچه شده‌اند.
                                    </p>
                                </div>

                                {/* Year pills */}
                                {selectedGroup.years.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={() => setSelectedYearKey('all')}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                                                selectedYearKey === 'all'
                                                    ? 'bg-indigo-600 text-white'
                                                    : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                                            }`}
                                        >
                                            همه سال‌ها
                                        </button>
                                        {selectedGroup.years.map((yk) => (
                                            <button
                                                key={yk}
                                                type="button"
                                                onClick={() => setSelectedYearKey(yk)}
                                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                                                    selectedYearKey === yk
                                                        ? 'bg-indigo-600 text-white'
                                                        : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                                                }`}
                                            >
                                                {yk === 'روز' ? 'قیمت روز' : `مدل ${yk}`}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* KPI Summary Row */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 p-3">
                                    <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                                        <TrendingDown className="w-3.5 h-3.5" />
                                        کمترین قیمت مراجع
                                    </span>
                                    <div className="text-base font-black text-emerald-950 dark:text-emerald-100 mt-1 font-mono">
                                        {formatTomanCompact(activeRefStats.minToman)} تومان
                                    </div>
                                    <div className="text-[10px] text-emerald-700/80 dark:text-emerald-400 font-mono">
                                        {formatTomanFull(activeRefStats.minToman)}
                                    </div>
                                </div>

                                <div className="rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60 p-3">
                                    <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                                        <Layers className="w-3.5 h-3.5" />
                                        میانگین قیمت مراجع
                                    </span>
                                    <div className="text-base font-black text-indigo-950 dark:text-indigo-100 mt-1 font-mono">
                                        {formatTomanCompact(activeRefStats.avgToman)} تومان
                                    </div>
                                    <div className="text-[10px] text-indigo-700/80 dark:text-indigo-400 font-mono">
                                        {formatTomanFull(activeRefStats.avgToman)}
                                    </div>
                                </div>

                                <div className="rounded-2xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/60 p-3">
                                    <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1">
                                        <TrendingUp className="w-3.5 h-3.5" />
                                        بیشترین قیمت مراجع
                                    </span>
                                    <div className="text-base font-black text-rose-950 dark:text-rose-100 mt-1 font-mono">
                                        {formatTomanCompact(activeRefStats.maxToman)} تومان
                                    </div>
                                    <div className="text-[10px] text-rose-700/80 dark:text-rose-400 font-mono">
                                        {formatTomanFull(activeRefStats.maxToman)}
                                    </div>
                                </div>
                            </div>

                            {/* Individual Source Quotes Merged */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-0.5">
                                {activeRefStats.quotes.map((q, idx) => {
                                    const diffPct =
                                        activeRefStats.avgToman > 0
                                            ? ((q.priceToman - activeRefStats.avgToman) /
                                                  activeRefStats.avgToman) *
                                              100
                                            : 0;
                                    return (
                                        <div
                                            key={`${q.sourceName}-${q.rawModelName}-${idx}`}
                                            className="rounded-xl border border-slate-200/80 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 px-3 py-2 flex items-center justify-between gap-2"
                                        >
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span
                                                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-black border ${getSourceBadgeClass(
                                                            q.sourceName
                                                        )}`}
                                                    >
                                                        {q.sourceName}
                                                    </span>
                                                    {q.year && (
                                                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                                            مدل {q.year}
                                                        </span>
                                                    )}
                                                    <span
                                                        className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${
                                                            q.status === 'کارخانه'
                                                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                                                : 'bg-slate-200/70 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                                                        }`}
                                                    >
                                                        {q.status}
                                                    </span>
                                                </div>
                                                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                                    {q.rawModelName}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <div className="text-left">
                                                    <div className="text-xs font-black font-mono text-slate-900 dark:text-white">
                                                        {formatTomanCompact(q.priceToman)}
                                                    </div>
                                                    {Math.abs(diffPct) >= 0.5 && q.status !== 'کارخانه' && (
                                                        <div
                                                            className={`text-[9px] font-bold font-mono ${
                                                                diffPct < 0
                                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                                    : 'text-rose-600 dark:text-rose-400'
                                                            }`}
                                                        >
                                                            {diffPct > 0 ? '+' : ''}
                                                            {diffPct.toFixed(1)}٪
                                                        </div>
                                                    )}
                                                </div>
                                                {onSelectApprovedPrice && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            onSelectApprovedPrice(
                                                                selectedGroup.displayName,
                                                                q.sourceName,
                                                                q.priceObj.price_rial
                                                            )
                                                        }
                                                        title="ثبت به عنوان قیمت مصوب"
                                                        className="w-6 h-6 rounded-lg bg-white dark:bg-slate-800 hover:bg-indigo-600 hover:text-white text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center transition cursor-pointer"
                                                    >
                                                        <Plus className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    )}

                    {/* A2. Smart Price Recommendation System (based on all active inquiries) */}
                    <PriceRecommendationPanel
                        modelName={selectedGroup?.displayName || divarActiveTitle || searchQuery.trim() || 'خودرو انتخاب‌شده'}
                        cityLabel={selectedCity ? selectedCity.name : 'کل ایران'}
                        condition={condition}
                        yearLabel={
                            yearMin && yearMax
                                ? yearMin === yearMax
                                    ? `مدل ${yearMin}`
                                    : `${yearMin} تا ${yearMax}`
                                : yearMin
                                ? `${yearMin} به بالا`
                                : yearMax
                                ? `تا ${yearMax}`
                                : selectedYearKey !== 'all' && selectedYearKey !== 'روز'
                                ? `مدل ${selectedYearKey}`
                                : undefined
                        }
                        refQuotesToman={
                            activeRefStats
                                ? (() => {
                                      const mkt = activeRefStats.quotes
                                          .filter((q) => q.status !== 'کارخانه')
                                          .map((q) => q.priceToman);
                                      return mkt.length > 0
                                          ? mkt
                                          : activeRefStats.quotes.map((q) => q.priceToman);
                                  })()
                                : []
                        }
                        refSourceCount={activeRefStats?.sourceCount || 0}
                        divarQuotesToman={divarListings
                            .map((l) => l.priceToman)
                            .filter((v): v is number => typeof v === 'number' && v > 0)}
                        onApplyApprovedPrice={onSelectApprovedPrice}
                        showToast={showToast}
                    />

                    {/* B. Live Divar Car Price & Listings Inquiry Panel */}
                    <section className="rounded-3xl border border-rose-200/80 dark:border-rose-900/60 bg-white dark:bg-slate-800/90 shadow-sm p-4 sm:p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                    <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                                    استعلام زنده قیمت و آگهی‌های دیوار
                                    {divarActiveTitle && (
                                        <span className="text-xs font-bold text-rose-600 dark:text-rose-400">
                                            ({divarActiveTitle})
                                        </span>
                                    )}
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                    جستجوی لحظه‌ای در آگهی‌های واقعی دیوار بر اساس مدل، شهر یا کل ایران، صفر/کارکرده، سال ساخت و میزان کارکرد همراه با تصاویر آگهی.
                                </p>
                            </div>
                            {divarFetchedAt && (
                                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 rounded-full flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" />
                                    استعلام زنده
                                </span>
                            )}
                        </div>

                        {/* Divar Filter Controls */}
                        <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700 p-3.5 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                                {/* Query */}
                                <div className="lg:col-span-5">
                                    <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                                        عبارت جستجو در دیوار
                                    </label>
                                    <input
                                        type="text"
                                        value={divarQuery}
                                        onChange={(e) => setDivarQuery(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') runDivarInquiry({ page: 1 });
                                        }}
                                        placeholder="مثلاً: کی ام سی J7 یا دنا پلاس"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-rose-500"
                                    />
                                </div>

                                {/* City / All Iran Searchable Dropdown */}
                                <div className="lg:col-span-4 relative" ref={cityDropdownRef}>
                                    <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                                        محدوده جغرافیایی ({citiesTotal ? `${citiesTotal.toLocaleString('fa-IR')} شهر` : 'کل ایران'})
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => setCityDropdownOpen((o) => !o)}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center justify-between gap-2 cursor-pointer"
                                    >
                                        <span className="flex items-center gap-1.5 truncate">
                                            {selectedCity ? (
                                                <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                            ) : (
                                                <Globe className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                            )}
                                            {selectedCity ? selectedCity.name : 'کل ایران (همه آگهی‌ها)'}
                                        </span>
                                        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    </button>

                                    {cityDropdownOpen && (
                                        <div className="absolute z-40 mt-1.5 w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-xl p-2 space-y-1.5">
                                            <input
                                                type="text"
                                                value={citySearch}
                                                onChange={(e) => setCitySearch(e.target.value)}
                                                placeholder="جستجوی نام شهر..."
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs outline-none focus:ring-1 focus:ring-rose-500"
                                                autoFocus
                                            />
                                            <div className="max-h-52 overflow-y-auto space-y-0.5">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setSelectedCity(null);
                                                        setCityDropdownOpen(false);
                                                        setCitySearch('');
                                                        runDivarInquiry({ cityId: 'all', page: 1 });
                                                    }}
                                                    className={`w-full text-right px-2.5 py-2 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer ${
                                                        !selectedCity
                                                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                            : 'hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                                                    }`}
                                                >
                                                    <Globe className="w-3.5 h-3.5" />
                                                    کل ایران (همه شهرها)
                                                </button>
                                                {filteredCities.map((c) => (
                                                    <button
                                                        key={c.id}
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedCity(c);
                                                            setCityDropdownOpen(false);
                                                            setCitySearch('');
                                                            runDivarInquiry({ cityId: c.id, page: 1 });
                                                        }}
                                                        className={`w-full text-right px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center justify-between cursor-pointer ${
                                                            selectedCity?.id === c.id
                                                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                                                : 'hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                                                        }`}
                                                    >
                                                        <span>{c.name}</span>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Condition Segmented */}
                                <div className="lg:col-span-3">
                                    <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                                        وضعیت کارکرد
                                    </label>
                                    <div className="grid grid-cols-3 gap-1 bg-slate-200/70 dark:bg-slate-800 p-0.5 rounded-xl">
                                        {(
                                            [
                                                { id: 'all', label: 'همه' },
                                                { id: 'zero', label: 'صفر' },
                                                { id: 'used', label: 'کارکرده' },
                                            ] as const
                                        ).map((opt) => (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                onClick={() => {
                                                    setCondition(opt.id);
                                                    const nextMMin = opt.id === 'zero' ? '' : mileageMin;
                                                    const nextMMax = opt.id === 'zero' ? '' : mileageMax;
                                                    if (opt.id === 'zero') {
                                                        setMileageMin('');
                                                        setMileageMax('');
                                                    }
                                                    runDivarInquiry({
                                                        condition: opt.id,
                                                        mileageMin: nextMMin,
                                                        mileageMax: nextMMax,
                                                        page: 1,
                                                    });
                                                }}
                                                className={`py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer ${
                                                    condition === opt.id
                                                        ? opt.id === 'zero'
                                                            ? 'bg-emerald-600 text-white shadow-xs'
                                                            : opt.id === 'used'
                                                            ? 'bg-amber-500 text-white shadow-xs'
                                                            : 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                                }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            {/* Year & Mileage Row */}
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                                {/* Production Year */}
                                <div className="md:col-span-4 space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                        <Calendar className="w-3 h-3 text-indigo-500" />
                                        سال ساخت (شمسی)
                                    </label>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        <select
                                            value={yearMin}
                                            onChange={(e) => setYearMin(e.target.value)}
                                            className="px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold outline-none"
                                        >
                                            <option value="">از سال (همه)</option>
                                            {YEAR_OPTIONS.map((y) => (
                                                <option key={y} value={y}>
                                                    از {y}
                                                </option>
                                            ))}
                                        </select>
                                        <select
                                            value={yearMax}
                                            onChange={(e) => setYearMax(e.target.value)}
                                            className="px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold outline-none"
                                        >
                                            <option value="">تا سال (همه)</option>
                                            {YEAR_OPTIONS.map((y) => (
                                                <option key={y} value={y}>
                                                    تا {y}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                {/* Mileage */}
                                <div className="md:col-span-4 space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                        <Gauge className="w-3 h-3 text-amber-500" />
                                        میزان کارکرد (کیلومتر)
                                    </label>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            disabled={condition === 'zero'}
                                            value={mileageMin}
                                            onChange={(e) => setMileageMin(e.target.value)}
                                            placeholder={condition === 'zero' ? '۰ (صفر)' : 'حداقل km'}
                                            className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold outline-none disabled:opacity-50"
                                        />
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            disabled={condition === 'zero'}
                                            value={mileageMax}
                                            onChange={(e) => setMileageMax(e.target.value)}
                                            placeholder={condition === 'zero' ? '۰ (صفر)' : 'حداکثر km'}
                                            className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold outline-none disabled:opacity-50"
                                        />
                                    </div>
                                </div>

                                {/* Sort */}
                                <div className="md:col-span-2 space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                        <SlidersHorizontal className="w-3 h-3" />
                                        مرتب‌سازی
                                    </label>
                                    <select
                                        value={divarSort}
                                        onChange={(e) => setDivarSort(e.target.value as any)}
                                        className="w-full px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold outline-none"
                                    >
                                        <option value="newest">جدیدترین</option>
                                        <option value="price_asc">ارزان‌ترین</option>
                                        <option value="price_desc">گران‌ترین</option>
                                        <option value="mileage_asc">کمترین کارکرد</option>
                                    </select>
                                </div>

                                {/* Submit Inquiry */}
                                <div className="md:col-span-2">
                                    <button
                                        type="button"
                                        disabled={divarLoading}
                                        onClick={() => runDivarInquiry({ page: 1 })}
                                        className="w-full py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm transition disabled:opacity-60 cursor-pointer"
                                    >
                                        <RefreshCw
                                            className={`w-3.5 h-3.5 ${divarLoading ? 'animate-spin' : ''}`}
                                        />
                                        استعلام
                                    </button>
                                </div>
                            </div>

                            {/* Quick Year & Mileage Chips */}
                            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                                <span className="text-[10px] font-bold text-slate-400 ml-1">فیلتر سریع:</span>
                                <button
                                    type="button"
                                    onClick={() => applyYearChip('1405', '1405')}
                                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold hover:border-indigo-400 cursor-pointer"
                                >
                                    مدل ۱۴۰۵
                                </button>
                                <button
                                    type="button"
                                    onClick={() => applyYearChip('1404', '1404')}
                                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold hover:border-indigo-400 cursor-pointer"
                                >
                                    مدل ۱۴۰۴
                                </button>
                                <button
                                    type="button"
                                    onClick={() => applyYearChip('1403', '1403')}
                                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold hover:border-indigo-400 cursor-pointer"
                                >
                                    مدل ۱۴۰۳
                                </button>
                                <button
                                    type="button"
                                    onClick={() => applyYearChip('1400', '1405')}
                                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold hover:border-indigo-400 cursor-pointer"
                                >
                                    ۱۴۰۰ به بالا
                                </button>
                                <span className="text-slate-300 dark:text-slate-600">|</span>
                                <button
                                    type="button"
                                    onClick={() => applyMileageChip('1', '20000')}
                                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold hover:border-amber-400 cursor-pointer"
                                >
                                    کارکرد زیر ۲۰ هزار
                                </button>
                                <button
                                    type="button"
                                    onClick={() => applyMileageChip('20000', '50000')}
                                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold hover:border-amber-400 cursor-pointer"
                                >
                                    ۲۰ تا ۵۰ هزار
                                </button>
                                <button
                                    type="button"
                                    onClick={() => applyMileageChip('50000', '100000')}
                                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold hover:border-amber-400 cursor-pointer"
                                >
                                    ۵۰ تا ۱۰۰ هزار
                                </button>
                                {(yearMin || yearMax || mileageMin || mileageMax || condition !== 'all') && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setCondition('all');
                                            setYearMin('');
                                            setYearMax('');
                                            setMileageMin('');
                                            setMileageMax('');
                                            runDivarInquiry({
                                                condition: 'all',
                                                yearMin: '',
                                                yearMax: '',
                                                mileageMin: '',
                                                mileageMax: '',
                                                page: 1,
                                            });
                                        }}
                                        className="px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10px] font-bold cursor-pointer"
                                    >
                                        حذف فیلترها
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Divar Stats Summary Bar */}
                        {divarStats && divarStats.totalListings > 0 && (
                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700 p-2.5">
                                    <span className="text-[10px] font-bold text-slate-500">تعداد آگهی</span>
                                    <div className="text-sm font-black text-slate-900 dark:text-white mt-0.5">
                                        {divarStats.totalListings.toLocaleString('fa-IR')} مورد
                                    </div>
                                    <span className="text-[9px] text-slate-400">
                                        {divarStats.pricedListings.toLocaleString('fa-IR')} قیمت‌دار
                                    </span>
                                </div>

                                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 p-2.5">
                                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                        کمترین آگهی
                                    </span>
                                    <div className="text-sm font-black font-mono text-emerald-900 dark:text-emerald-100 mt-0.5">
                                        {formatTomanCompact(divarStats.minToman)}
                                    </div>
                                </div>

                                <div className="rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/60 p-2.5">
                                    <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                        میانه واقعی دیوار
                                    </span>
                                    <div className="text-sm font-black font-mono text-rose-900 dark:text-rose-100 mt-0.5">
                                        {formatTomanCompact(divarStats.medianToman)}
                                    </div>
                                    {divarVsRefDiffPct !== null && Math.abs(divarVsRefDiffPct) >= 0.3 && (
                                        <span
                                            className={`text-[9px] font-black ${
                                                divarVsRefDiffPct < 0
                                                    ? 'text-emerald-700 dark:text-emerald-400'
                                                    : 'text-rose-700 dark:text-rose-400'
                                            }`}
                                        >
                                            {Math.abs(divarVsRefDiffPct).toFixed(1)}٪{' '}
                                            {divarVsRefDiffPct < 0 ? 'زیر میانگین مراجع' : 'بالای میانگین مراجع'}
                                        </span>
                                    )}
                                </div>

                                <div className="rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60 p-2.5">
                                    <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                                        میانگین دیوار
                                    </span>
                                    <div className="text-sm font-black font-mono text-indigo-900 dark:text-indigo-100 mt-0.5">
                                        {formatTomanCompact(divarStats.avgToman)}
                                    </div>
                                </div>

                                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700 p-2.5">
                                    <span className="text-[10px] font-bold text-slate-500">بیشترین آگهی</span>
                                    <div className="text-sm font-black font-mono text-slate-900 dark:text-white mt-0.5">
                                        {formatTomanCompact(divarStats.maxToman)}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Error / Loading / Visual Divar Listing Cards Grid */}
                        {divarError && (
                            <div className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3.5 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                {divarError}
                            </div>
                        )}

                        {divarLoading ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                {Array.from({ length: 6 }).map((_, i) => (
                                    <div
                                        key={i}
                                        className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden animate-pulse"
                                    >
                                        <div className="aspect-[4/3] bg-slate-200 dark:bg-slate-700" />
                                        <div className="p-3 space-y-2">
                                            <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-4/5" />
                                            <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-1/2" />
                                            <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-2/3" />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : sortedDivarListings.length === 0 ? (
                            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 py-10 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                                آگهی‌ای با این فیلترها در دیوار پیدا نشد. محدوده سال ساخت، کارکرد یا شهر را گسترده‌تر کنید.
                            </div>
                        ) : (
                            <>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                                    {sortedDivarListings.map((item) => {
                                        const diffVsRef =
                                            item.priceToman && activeRefStats?.avgToman
                                                ? ((item.priceToman - activeRefStats.avgToman) /
                                                      activeRefStats.avgToman) *
                                                  100
                                                : null;
                                        return (
                                            <article
                                                key={item.token}
                                                className="group rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/50 overflow-hidden flex flex-col hover:border-rose-300 dark:hover:border-rose-700 hover:shadow-md transition"
                                            >
                                                {/* Real Divar Listing Image (click to open full details) */}
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedListingDetail(item)}
                                                    className="relative aspect-[4/3] bg-slate-100 dark:bg-slate-800 overflow-hidden block w-full text-right cursor-pointer"
                                                >
                                                    {item.imageUrl ? (
                                                        <img
                                                            src={item.imageUrl}
                                                            alt={item.title}
                                                            loading="lazy"
                                                            className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                                                        />
                                                    ) : (
                                                        <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-1">
                                                            <Car className="w-8 h-8 opacity-40" />
                                                            <span className="text-[10px]">بدون تصویر</span>
                                                        </div>
                                                    )}

                                                    {/* Condition badge */}
                                                    <span
                                                        className={`absolute top-2 right-2 px-2 py-0.5 rounded-lg text-[10px] font-black shadow-xs ${
                                                            item.isZero
                                                                ? 'bg-emerald-600 text-white'
                                                                : 'bg-slate-900/80 text-white backdrop-blur-xs'
                                                        }`}
                                                    >
                                                        {item.isZero
                                                            ? 'صفر کیلومتر'
                                                            : item.mileageText || 'کارکرده'}
                                                    </span>

                                                    {/* Urgent / Ladder badge */}
                                                    {item.badge && (
                                                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[10px] font-black shadow-xs">
                                                            {item.badge}
                                                        </span>
                                                    )}

                                                    {/* Image count */}
                                                    {item.imageCount > 0 && (
                                                        <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-bold flex items-center gap-1">
                                                            <Camera className="w-3 h-3" />
                                                            {item.imageCount.toLocaleString('fa-IR')}
                                                        </span>
                                                    )}

                                                    {/* Year pill */}
                                                    {item.year && (
                                                        <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-white/90 text-slate-900 text-[10px] font-black">
                                                            مدل {item.year}
                                                        </span>
                                                    )}
                                                </button>

                                                {/* Listing Details */}
                                                <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                                                    <div className="space-y-1.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedListingDetail(item)}
                                                            className="text-right w-full text-xs font-black text-slate-900 dark:text-white line-clamp-2 hover:text-rose-600 dark:hover:text-rose-400 transition leading-5 cursor-pointer"
                                                        >
                                                            {item.title}
                                                        </button>

                                                        <div className="flex items-center justify-between gap-1.5">
                                                            <span className="text-sm font-black font-mono text-rose-700 dark:text-rose-400">
                                                                {item.priceToman
                                                                    ? `${formatTomanCompact(item.priceToman)} تومان`
                                                                    : item.priceText}
                                                            </span>
                                                            {diffVsRef !== null &&
                                                                Math.abs(diffVsRef) >= 1 &&
                                                                Math.abs(diffVsRef) <= 60 && (
                                                                    <span
                                                                        className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                                                            diffVsRef < 0
                                                                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                                                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                                                        }`}
                                                                    >
                                                                        {diffVsRef > 0 ? '+' : ''}
                                                                        {diffVsRef.toFixed(0)}٪
                                                                    </span>
                                                                )}
                                                        </div>
                                                        {item.priceToman && (
                                                            <div className="text-[10px] font-mono text-slate-400">
                                                                {formatTomanFull(item.priceToman)}
                                                            </div>
                                                        )}
                                                    </div>

                                                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                                                        <div className="flex flex-col gap-0.5 min-w-0">
                                                            <span className="flex items-center gap-1 truncate font-bold text-slate-600 dark:text-slate-300">
                                                                <MapPin className="w-3 h-3 text-rose-500 shrink-0" />
                                                                {[item.city, item.district].filter(Boolean).join(' • ') ||
                                                                    'نامشخص'}
                                                            </span>
                                                            <span className="flex items-center gap-1 truncate">
                                                                {item.isShowroom ? (
                                                                    <Building2 className="w-3 h-3 shrink-0" />
                                                                ) : (
                                                                    <User className="w-3 h-3 shrink-0" />
                                                                )}
                                                                {item.isShowroom ? 'نمایشگاه' : 'آگهی شخصی'}
                                                            </span>
                                                        </div>
                                                        <a
                                                            href={item.url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white dark:bg-rose-950/50 dark:hover:bg-rose-600 dark:text-rose-300 dark:hover:text-white border border-rose-200 dark:border-rose-800 font-black flex items-center gap-1 transition"
                                                        >
                                                            <span>دیوار</span>
                                                            <ExternalLink className="w-3 h-3" />
                                                        </a>
                                                    </div>
                                                </div>
                                            </article>
                                        );
                                    })}
                                </div>

                                {divarHasNext && (
                                    <div className="flex justify-center pt-2">
                                        <button
                                            type="button"
                                            disabled={divarLoadingMore}
                                            onClick={() =>
                                                runDivarInquiry({ page: divarNextPage, append: true })
                                            }
                                            className="px-5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-white text-xs font-black flex items-center gap-2 transition disabled:opacity-60 cursor-pointer"
                                        >
                                            <RefreshCw
                                                className={`w-3.5 h-3.5 ${
                                                    divarLoadingMore ? 'animate-spin' : ''
                                                }`}
                                            />
                                            {divarLoadingMore
                                                ? 'در حال بارگذاری...'
                                                : 'بارگذاری آگهی‌های بیشتر از دیوار'}
                                        </button>
                                    </div>
                                )}
                            </>
                        )}
                    </section>
                </div>
            </div>

            <DivarListingDetailModal
                listing={selectedListingDetail}
                referenceAvgToman={activeRefStats?.avgToman || null}
                onClose={() => setSelectedListingDetail(null)}
                showToast={showToast}
            />
        </div>
    );
};

export default QuickCarFinder;

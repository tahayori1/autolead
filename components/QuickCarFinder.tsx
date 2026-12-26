import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import type { ScrapedCarPrice } from '../types';
import {
    mergeSimilarCarPrices,
    filterMergedCars,
    formatTomanCompact,
    formatTomanFull,
    faToEnDigits,
    getBrandPriorityRank,
    type MergedCarGroup,
} from '../utils/carPriceMerger';
import { calculatePriceRecommendation } from '../utils/priceRecommendationEngine';
import PriceRecommendationPanel from './PriceRecommendationPanel';
import DivarListingDetailModal from './DivarListingDetailModal';
import { parseJsonResponse } from '../utils/safeJson';
import {
    Search,
    Car,
    MapPin,
    Globe,
    RefreshCw,
    ExternalLink,
    Camera,
    SlidersHorizontal,
    Plus,
    X,
    AlertCircle,
    ChevronDown,
    ChevronUp,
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
    personalCount?: number;
    showroomCount?: number;
    personalMedianToman?: number;
    showroomMedianToman?: number;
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

type ActiveWorkspaceTab = 'divar' | 'recommendation' | 'sources';

const POPULAR_MODELS = [
    'کی ام سی J7',
    'کی ام سی X5',
    'کی ام سی T9',
    'جک S5',
    'جک J4',
    'دنا پلاس اتومات',
    'تارا اتومات',
    'شاهین',
    'هیوندای توسان',
];

const YEAR_OPTIONS = Array.from({ length: 17 }, (_, i) => String(1405 - i)); // 1405..1389

const FALLBACK_CITIES: DivarCity[] = [
    { id: '1', name: 'تهران', slug: 'tehran' },
    { id: '6', name: 'شیراز', slug: 'shiraz' },
    { id: '3', name: 'مشهد', slug: 'mashhad' },
    { id: '4', name: 'اصفهان', slug: 'isfahan' },
    { id: '2', name: 'کرج', slug: 'karaj' },
    { id: '5', name: 'تبریز', slug: 'tabriz' },
    { id: '15', name: 'قم', slug: 'qom' },
    { id: '7', name: 'اهواز', slug: 'ahvaz' },
    { id: '9', name: 'کرمانشاه', slug: 'kermanshah' },
    { id: '10', name: 'ارومیه', slug: 'urmia' },
    { id: '11', name: 'رشت', slug: 'rasht' },
    { id: '13', name: 'کرمان', slug: 'kerman' },
    { id: '14', name: 'یزد', slug: 'yazd' },
];

const QuickCarFinder: React.FC<QuickCarFinderProps> = ({
    prices,
    onSelectApprovedPrice,
    showToast,
}) => {
    // 1. Merge similar cars across all price sources
    const mergedGroups = useMemo(() => mergeSimilarCarPrices(prices), [prices]);

    const availableBrands = useMemo(() => {
        const counts = new Map<string, number>();
        mergedGroups.forEach((g) => counts.set(g.brand, (counts.get(g.brand) || 0) + 1));
        return Array.from(counts.entries())
            .sort((a, b) => {
                const ra = getBrandPriorityRank(a[0]);
                const rb = getBrandPriorityRank(b[0]);
                if (ra !== rb) return ra - rb;
                return b[1] - a[1] || a[0].localeCompare(b[0], 'fa-IR');
            })
            .map(([brand, count]) => ({ brand, count }));
    }, [mergedGroups]);

    // Master list search & filter state
    const [searchQuery, setSearchQuery] = useState('');
    const [brandFilter, setBrandFilter] = useState('all');
    const [minSources, setMinSources] = useState<number>(1);
    const [sortMode, setSortMode] = useState<'sources' | 'cheapest' | 'expensive' | 'name'>('sources');
    const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
    const [selectedYearKey, setSelectedYearKey] = useState<string>('all');
    const [activeTab, setActiveTab] = useState<ActiveWorkspaceTab>('divar');
    const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
    const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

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

    // 2. Divar Live Inquiry State
    const [divarQuery, setDivarQuery] = useState('');
    const [cities, setCities] = useState<DivarCity[]>(FALLBACK_CITIES);
    const [citiesTotal, setCitiesTotal] = useState(0);
    const [selectedCity, setSelectedCity] = useState<DivarCity | null>(null);
    const [cityDropdownOpen, setCityDropdownOpen] = useState(false);
    const [citySearch, setCitySearch] = useState('');
    const cityDropdownRef = useRef<HTMLDivElement | null>(null);

    const [condition, setCondition] = useState<'all' | 'zero' | 'used'>('all');
    const [sellerType, setSellerType] = useState<'all' | 'personal' | 'showroom'>('all');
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
    const [divarActiveTitle, setDivarActiveTitle] = useState('');
    const [selectedListingDetail, setSelectedListingDetail] = useState<DivarListing | null>(null);

    // Load Iranian cities once
    useEffect(() => {
        let cancelled = false;
        fetch('/api/divar/cities', {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
        })
            .then((r) => parseJsonResponse(r, 'دریافت شهرهای دیوار'))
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
                sellerType: 'all' | 'personal' | 'showroom';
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
            const sellerVal = overrides?.sellerType ?? sellerType;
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
                params.set('sellerType', sellerVal);
                if (yMinVal) params.set('yearMin', faToEnDigits(yMinVal));
                if (yMaxVal) params.set('yearMax', faToEnDigits(yMaxVal));
                if (mMinVal) params.set('mileageMin', faToEnDigits(mMinVal));
                if (mMaxVal) params.set('mileageMax', faToEnDigits(mMaxVal));
                params.set('page', String(pageVal));
                params.set('pages', '2');

                const res = await fetch(`/api/divar/search?${params.toString()}`, {
                    headers: { Accept: 'application/json' },
                    cache: 'no-store',
                });
                const data = await parseJsonResponse(res, 'استعلام دیوار');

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
        [divarQuery, selectedCity, condition, sellerType, yearMin, yearMax, mileageMin, mileageMax, showToast]
    );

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

    // Auto-load first merged car once available
    const hasAutoLoadedRef = useRef(false);
    useEffect(() => {
        if (!hasAutoLoadedRef.current && selectedGroup) {
            hasAutoLoadedRef.current = true;
            setDivarQuery(selectedGroup.divarQuery);
            runDivarInquiry({ q: selectedGroup.divarQuery, page: 1 });
        }
    }, [selectedGroup, runDivarInquiry]);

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

    const refQuotesToman = useMemo(() => {
        if (!activeRefStats) return [];
        const market = activeRefStats.quotes
            .filter((q) => q.status !== 'کارخانه')
            .map((q) => q.priceToman);
        return market.length > 0 ? market : activeRefStats.quotes.map((q) => q.priceToman);
    }, [activeRefStats]);

    const divarQuotesToman = useMemo(
        () =>
            divarListings
                .map((l) => l.priceToman)
                .filter((v): v is number => typeof v === 'number' && v > 0),
        [divarListings]
    );

    const activeYearLabel = useMemo(() => {
        if (yearMin && yearMax) return yearMin === yearMax ? `مدل ${yearMin}` : `${yearMin} تا ${yearMax}`;
        if (yearMin) return `${yearMin} به بالا`;
        if (yearMax) return `تا ${yearMax}`;
        if (selectedYearKey !== 'all' && selectedYearKey !== 'روز') return `مدل ${selectedYearKey}`;
        return undefined;
    }, [yearMin, yearMax, selectedYearKey]);

    const quickRec = useMemo(
        () =>
            calculatePriceRecommendation({
                modelName: selectedGroup?.displayName || divarActiveTitle || searchQuery.trim() || 'خودرو',
                cityLabel: selectedCity ? selectedCity.name : 'کل ایران',
                condition,
                yearLabel: activeYearLabel,
                refQuotesToman,
                refSourceCount: activeRefStats?.sourceCount || 0,
                divarQuotesToman,
                manualQuotes: [],
                strategy: 'fair_market',
                adjustmentPct: 0,
            }),
        [
            selectedGroup?.displayName,
            divarActiveTitle,
            searchQuery,
            selectedCity,
            condition,
            activeYearLabel,
            refQuotesToman,
            activeRefStats?.sourceCount,
            divarQuotesToman,
        ]
    );

    const divarVsRefDiffPct = useMemo(() => {
        if (!divarStats?.medianToman || !activeRefStats?.avgToman) return null;
        return ((divarStats.medianToman - activeRefStats.avgToman) / activeRefStats.avgToman) * 100;
    }, [divarStats, activeRefStats]);

    const activeExtraFiltersCount =
        (yearMin ? 1 : 0) + (yearMax ? 1 : 0) + (mileageMin ? 1 : 0) + (mileageMax ? 1 : 0);

    const handlePrimarySearch = () => {
        const q = searchQuery.trim() || divarQuery.trim() || selectedGroup?.divarQuery || '';
        setDivarQuery(q);
        setActiveTab('divar');
        runDivarInquiry({ q, page: 1 });
    };

    const resetAdvancedFilters = () => {
        setYearMin('');
        setYearMax('');
        setMileageMin('');
        setMileageMax('');
        setCondition('all');
        setSellerType('all');
        runDivarInquiry({
            condition: 'all',
            sellerType: 'all',
            yearMin: '',
            yearMax: '',
            mileageMin: '',
            mileageMax: '',
            page: 1,
        });
    };

    const applyYearPreset = (yMin: string, yMax: string) => {
        setYearMin(yMin);
        setYearMax(yMax);
        runDivarInquiry({ yearMin: yMin, yearMax: yMax, page: 1 });
    };

    const applyMileagePreset = (mMin: string, mMax: string) => {
        setCondition('used');
        setMileageMin(mMin);
        setMileageMax(mMax);
        runDivarInquiry({ condition: 'used', mileageMin: mMin, mileageMax: mMax, page: 1 });
    };

    return (
        <div className="space-y-4">
            {/* 1. Single Unified Search & Quick Controls Bar */}
            <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                    {/* Primary Car Search */}
                    <div className="md:col-span-5 relative">
                        <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handlePrimarySearch();
                            }}
                            placeholder="جستجوی خودرو... (مثلاً J7، دنا پلاس، 207)"
                            className="w-full pr-10 pl-9 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-sm font-bold text-slate-900 dark:text-white placeholder:font-normal placeholder:text-slate-400 outline-none focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                title="پاک کردن"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    {/* City / All Iran Selector */}
                    <div className="md:col-span-3 relative" ref={cityDropdownRef}>
                        <button
                            type="button"
                            onClick={() => setCityDropdownOpen((o) => !o)}
                            title={citiesTotal ? `انتخاب از ${citiesTotal.toLocaleString('fa-IR')} شهر` : 'انتخاب شهر'}
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center justify-between gap-2 transition cursor-pointer"
                        >
                            <span className="flex items-center gap-1.5 min-w-0">
                                {selectedCity ? (
                                    <MapPin className="w-4 h-4 text-rose-500 shrink-0" />
                                ) : (
                                    <Globe className="w-4 h-4 text-slate-500 shrink-0" />
                                )}
                                <span className="truncate">
                                    {selectedCity ? selectedCity.name : 'کل ایران'}
                                </span>
                            </span>
                            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>

                        {cityDropdownOpen && (
                            <div className="absolute z-40 mt-1.5 w-full min-w-[220px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-2 space-y-1.5">
                                <input
                                    type="text"
                                    value={citySearch}
                                    onChange={(e) => setCitySearch(e.target.value)}
                                    placeholder={
                                        citiesTotal
                                            ? `جستجو در ${citiesTotal.toLocaleString('fa-IR')} شهر...`
                                            : 'جستجوی شهر...'
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:ring-2 focus:ring-indigo-500/30"
                                    autoFocus
                                />
                                <div className="max-h-56 overflow-y-auto space-y-0.5">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedCity(null);
                                            setCityDropdownOpen(false);
                                            setCitySearch('');
                                            runDivarInquiry({ cityId: 'all', page: 1 });
                                        }}
                                        className={`w-full text-right px-2.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                                            !selectedCity
                                                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                                                : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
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
                                            className={`w-full text-right px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                                                selectedCity?.id === c.id
                                                    ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 font-bold'
                                                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                                            }`}
                                        >
                                            {c.name}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Condition Segmented Toggle */}
                    <div className="md:col-span-2 grid grid-cols-3 gap-0.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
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
                                className={`py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                                    condition === opt.id
                                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    {/* Single Primary CTA */}
                    <div className="md:col-span-2">
                        <button
                            type="button"
                            disabled={divarLoading}
                            onClick={handlePrimarySearch}
                            className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition disabled:opacity-60 cursor-pointer"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${divarLoading ? 'animate-spin' : ''}`} />
                            <span>استعلام دیوار</span>
                        </button>
                    </div>
                </div>

                {/* Quiet Popular Shortcuts Row */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-xs">
                    <span className="text-slate-400 shrink-0">پرجستجو:</span>
                    {POPULAR_MODELS.map((model) => (
                        <button
                            key={model}
                            type="button"
                            onClick={() => {
                                setSearchQuery(model);
                                const matches = filterMergedCars(mergedGroups, model);
                                if (matches[0]) {
                                    handleSelectMergedCar(matches[0]);
                                } else {
                                    setDivarQuery(model);
                                    runDivarInquiry({ q: model, page: 1 });
                                }
                            }}
                            className="text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 font-medium whitespace-nowrap transition cursor-pointer"
                        >
                            {model}
                        </button>
                    ))}
                </div>
            </section>

            {/* 2. Calm Master-Detail Workspace */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                {/* Right Rail: Scannable Models List */}
                <aside className="xl:col-span-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-slate-800 dark:text-white">
                                مدل‌های ادغام‌شده ({filteredGroups.length.toLocaleString('fa-IR')})
                            </span>
                            <select
                                value={sortMode}
                                onChange={(e) => setSortMode(e.target.value as typeof sortMode)}
                                className="text-xs font-medium text-slate-600 dark:text-slate-300 bg-transparent outline-none cursor-pointer"
                                aria-label="مرتب‌سازی مدل‌ها"
                            >
                                <option value="sources" className="dark:bg-slate-900">اولویت برند</option>
                                <option value="cheapest" className="dark:bg-slate-900">ارزان‌ترین</option>
                                <option value="expensive" className="dark:bg-slate-900">گران‌ترین</option>
                                <option value="name" className="dark:bg-slate-900">حروف الفبا</option>
                            </select>
                        </div>

                        <div className="flex items-center gap-2">
                            <select
                                value={brandFilter}
                                onChange={(e) => setBrandFilter(e.target.value)}
                                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none"
                            >
                                <option value="all">همه برندها</option>
                                {availableBrands.map(({ brand, count }) => (
                                    <option key={brand} value={brand}>
                                        {brand} ({count.toLocaleString('fa-IR')})
                                    </option>
                                ))}
                            </select>

                            <button
                                type="button"
                                onClick={() => setMinSources((prev) => (prev >= 2 ? 1 : 2))}
                                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition cursor-pointer ${
                                    minSources >= 2
                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                }`}
                            >
                                چندمرجع
                            </button>
                        </div>
                    </div>

                    <div className="max-h-[680px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                        {filteredGroups.length === 0 ? (
                            <div className="p-6 text-center space-y-2.5">
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    مدلی در فهرست مراجع پیدا نشد.
                                </p>
                                {searchQuery.trim() && (
                                    <button
                                        type="button"
                                        onClick={handlePrimarySearch}
                                        className="px-3.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition cursor-pointer"
                                    >
                                        جستجوی مستقیم در دیوار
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
                                        className={`w-full text-right px-4 py-3 transition cursor-pointer flex items-center justify-between gap-3 ${
                                            isActive
                                                ? 'bg-indigo-50/80 dark:bg-indigo-950/40'
                                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                        }`}
                                    >
                                        <div className="min-w-0">
                                            <div
                                                className={`text-xs sm:text-[13px] truncate ${
                                                    isActive
                                                        ? 'font-black text-indigo-900 dark:text-indigo-200'
                                                        : 'font-bold text-slate-800 dark:text-slate-100'
                                                }`}
                                            >
                                                {group.displayName}
                                            </div>
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                                {group.brand}
                                                <span className="mx-1.5" aria-hidden="true">·</span>
                                                {group.sourceCount.toLocaleString('fa-IR')} مرجع
                                            </div>
                                        </div>

                                        <div className="text-left shrink-0 font-mono tabular-nums">
                                            <div
                                                className={`text-xs font-black ${
                                                    isActive
                                                        ? 'text-indigo-700 dark:text-indigo-300'
                                                        : 'text-slate-900 dark:text-white'
                                                }`}
                                            >
                                                {formatTomanCompact(group.avgToman)}
                                            </div>
                                            <div className="text-[10px] text-slate-400">تومان</div>
                                        </div>
                                    </button>
                                );
                            })
                        )}
                        {filteredGroups.length > 80 && (
                            <div className="p-3 text-center text-[11px] text-slate-400">
                                برای نمایش دقیق‌تر نام مدل را تایپ کنید ({filteredGroups.length.toLocaleString('fa-IR')} مورد).
                            </div>
                        )}
                    </div>
                </aside>

                {/* Main Workspace: Executive Summary + Priority Tabs */}
                <section className="xl:col-span-8 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden min-w-0">
                    {/* Header + 3-Metric Decision Strip */}
                    <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                                <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white truncate">
                                    {selectedGroup?.displayName || divarActiveTitle || 'انتخاب خودرو'}
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    {selectedGroup ? selectedGroup.brand : 'جستجوی مستقیم دیوار'}
                                    <span className="mx-1.5" aria-hidden="true">·</span>
                                    {selectedCity ? selectedCity.name : 'کل ایران'}
                                    {activeYearLabel && (
                                        <>
                                            <span className="mx-1.5" aria-hidden="true">·</span>
                                            {activeYearLabel}
                                        </>
                                    )}
                                </p>
                            </div>

                            {/* Year selector for reference prices */}
                            {selectedGroup && selectedGroup.years.length > 1 && (
                                <select
                                    value={selectedYearKey}
                                    onChange={(e) => setSelectedYearKey(e.target.value)}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none"
                                    aria-label="سال مدل مراجع"
                                >
                                    <option value="all">همه سال‌ها</option>
                                    {selectedGroup.years.map((yk) => (
                                        <option key={yk} value={yk}>
                                            {yk === 'روز' ? 'قیمت روز' : `مدل ${yk}`}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>

                        {/* Calm 3-Metric Decision Strip (Hairline-divided, zero nested boxes) */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-0 sm:divide-x sm:divide-x-reverse divide-slate-200/80 dark:divide-slate-800 pt-1">
                            {/* Metric 1: Reference Average */}
                            <button
                                type="button"
                                onClick={() => setActiveTab('sources')}
                                className="text-right sm:pl-4 hover:opacity-80 transition cursor-pointer"
                            >
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                    میانگین مراجع
                                </div>
                                <div className="text-lg sm:text-xl font-black font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                                    {activeRefStats
                                        ? `${formatTomanCompact(activeRefStats.avgToman)}`
                                        : '—'}
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                                    {activeRefStats
                                        ? `${activeRefStats.sourceCount.toLocaleString('fa-IR')} مرجع · ${formatTomanCompact(activeRefStats.minToman)} تا ${formatTomanCompact(activeRefStats.maxToman)}`
                                        : 'داده‌ای ثبت نشده'}
                                </div>
                            </button>

                            {/* Metric 2: Divar Real Median */}
                            <button
                                type="button"
                                onClick={() => setActiveTab('divar')}
                                className="text-right sm:px-4 hover:opacity-80 transition cursor-pointer"
                            >
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                    میانه آگهی‌های دیوار
                                </div>
                                <div className="text-lg sm:text-xl font-black font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                                    {divarStats?.medianToman
                                        ? `${formatTomanCompact(divarStats.medianToman)}`
                                        : divarLoading
                                        ? '...'
                                        : '—'}
                                </div>
                                <div className="text-[11px] mt-0.5">
                                    {divarStats && divarStats.totalListings > 0 ? (
                                        <span className="text-slate-400">
                                            {divarStats.totalListings.toLocaleString('fa-IR')} آگهی
                                            {divarVsRefDiffPct !== null && Math.abs(divarVsRefDiffPct) >= 0.5 && (
                                                <>
                                                    <span className="mx-1" aria-hidden="true">·</span>
                                                    <span
                                                        className={
                                                            divarVsRefDiffPct < 0
                                                                ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                                                                : 'text-rose-600 dark:text-rose-400 font-bold'
                                                        }
                                                    >
                                                        {Math.abs(divarVsRefDiffPct).toFixed(1)}٪{' '}
                                                        {divarVsRefDiffPct < 0 ? 'ارزان‌تر' : 'گران‌تر'}
                                                    </span>
                                                </>
                                            )}
                                        </span>
                                    ) : (
                                        <span className="text-slate-400">در انتظار استعلام</span>
                                    )}
                                </div>
                            </button>

                            {/* Metric 3: Recommended Fair Price */}
                            <button
                                type="button"
                                onClick={() => setActiveTab('recommendation')}
                                className="text-right sm:pr-4 hover:opacity-80 transition cursor-pointer"
                            >
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                    پیشنهاد منصفانه
                                </div>
                                <div className="text-lg sm:text-xl font-black font-mono tabular-nums text-indigo-600 dark:text-indigo-400 mt-0.5">
                                    {quickRec.hasData
                                        ? `${formatTomanCompact(quickRec.fairMarketToman)}`
                                        : '—'}
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5">
                                    {quickRec.hasData
                                        ? `اطمینان ${quickRec.confidenceScore.toLocaleString('fa-IR')}٪ · مشاهده جزئیات`
                                        : 'نیاز به داده بیشتر'}
                                </div>
                            </button>
                        </div>
                    </div>

                    {/* Priority Tab Switcher */}
                    <nav
                        className="px-4 sm:px-5 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-6 overflow-x-auto"
                        aria-label="بخش‌های اطلاعات خودرو"
                    >
                        {(
                            [
                                {
                                    id: 'divar',
                                    label: 'آگهی‌های دیوار',
                                    count: sortedDivarListings.length,
                                },
                                {
                                    id: 'recommendation',
                                    label: 'پیشنهاد قیمت',
                                    count: null,
                                },
                                {
                                    id: 'sources',
                                    label: 'مراجع قیمت',
                                    count: activeRefStats?.quotes.length || 0,
                                },
                            ] as const
                        ).map((tab) => {
                            const isActive = activeTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`py-3 text-xs sm:text-[13px] font-bold whitespace-nowrap shrink-0 border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                                        isActive
                                            ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                                            : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    <span>{tab.label}</span>
                                    {tab.count !== null && tab.count > 0 && (
                                        <span className="text-[11px] font-mono tabular-nums opacity-75">
                                            ({tab.count.toLocaleString('fa-IR')})
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </nav>

                    {/* Tab Panels */}
                    <div className="p-4 sm:p-5">
                        {/* TAB 1: Divar Live Listings (Primary / Default) */}
                        {activeTab === 'divar' && (
                            <div className="space-y-4">
                                {/* Compact Single-Row Toolbar */}
                                <div className="flex flex-wrap items-center justify-between gap-2.5">
                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                        {/* Seller Type Filter: All / Personal / Showroom */}
                                        <div
                                            className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800"
                                            role="group"
                                            aria-label="فیلتر نوع فروشنده"
                                        >
                                            {(
                                                [
                                                    { id: 'all', label: 'همه فروشندگان' },
                                                    { id: 'personal', label: 'شخصی' },
                                                    { id: 'showroom', label: 'نمایشگاه' },
                                                ] as const
                                            ).map((opt) => (
                                                <button
                                                    key={opt.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setSellerType(opt.id);
                                                        runDivarInquiry({ sellerType: opt.id, page: 1 });
                                                    }}
                                                    className={`px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                                                        sellerType === opt.id
                                                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                                    }`}
                                                >
                                                    {opt.label}
                                                </button>
                                            ))}
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => setShowAdvancedFilters((v) => !v)}
                                            className={`px-3 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
                                                showAdvancedFilters || activeExtraFiltersCount > 0
                                                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300'
                                                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                            }`}
                                        >
                                            <SlidersHorizontal className="w-3.5 h-3.5" />
                                            <span>
                                                سال و کارکرد
                                                {activeExtraFiltersCount > 0
                                                    ? ` (${activeExtraFiltersCount.toLocaleString('fa-IR')})`
                                                    : ''}
                                            </span>
                                            {showAdvancedFilters ? (
                                                <ChevronUp className="w-3.5 h-3.5" />
                                            ) : (
                                                <ChevronDown className="w-3.5 h-3.5" />
                                            )}
                                        </button>

                                        {(activeExtraFiltersCount > 0 || condition !== 'all' || sellerType !== 'all') && (
                                            <button
                                                type="button"
                                                onClick={resetAdvancedFilters}
                                                className="text-xs text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap cursor-pointer"
                                            >
                                                بازنشانی
                                            </button>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-3">
                                        {sellerType === 'all' &&
                                            divarStats &&
                                            ((divarStats.personalCount || 0) > 0 || (divarStats.showroomCount || 0) > 0) && (
                                                <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                                    شخصی: {(divarStats.personalCount || 0).toLocaleString('fa-IR')}
                                                    <span className="mx-1.5" aria-hidden="true">·</span>
                                                    نمایشگاه: {(divarStats.showroomCount || 0).toLocaleString('fa-IR')}
                                                </span>
                                            )}
                                        <select
                                            value={divarSort}
                                            onChange={(e) => setDivarSort(e.target.value as typeof divarSort)}
                                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
                                            aria-label="مرتب‌سازی آگهی‌ها"
                                        >
                                            <option value="newest">جدیدترین</option>
                                            <option value="price_asc">ارزان‌ترین</option>
                                            <option value="price_desc">گران‌ترین</option>
                                            <option value="mileage_asc">کمترین کارکرد</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Progressive Disclosure: Advanced Filters (Year / Mileage / Custom Divar Phrase) */}
                                {showAdvancedFilters && (
                                    <div className="rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 p-3.5 space-y-3">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
                                            <div className="space-y-1">
                                                <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                                    عبارت دقیق در دیوار
                                                </label>
                                                <input
                                                    type="text"
                                                    value={divarQuery}
                                                    onChange={(e) => setDivarQuery(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter') runDivarInquiry({ page: 1 });
                                                    }}
                                                    placeholder="مثلاً: کی ام سی J7"
                                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-rose-500/30"
                                                />
                                            </div>

                                            <div className="space-y-1">
                                                <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                                    سال ساخت (شمسی)
                                                </label>
                                                <div className="grid grid-cols-2 gap-1.5">
                                                    <select
                                                        value={yearMin}
                                                        onChange={(e) => setYearMin(e.target.value)}
                                                        className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
                                                    >
                                                        <option value="">از سال</option>
                                                        {YEAR_OPTIONS.map((y) => (
                                                            <option key={y} value={y}>{y}</option>
                                                        ))}
                                                    </select>
                                                    <select
                                                        value={yearMax}
                                                        onChange={(e) => setYearMax(e.target.value)}
                                                        className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
                                                    >
                                                        <option value="">تا سال</option>
                                                        {YEAR_OPTIONS.map((y) => (
                                                            <option key={y} value={y}>{y}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                            </div>

                                            <div className="space-y-1">
                                                <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                                    کارکرد (کیلومتر)
                                                </label>
                                                <div className="grid grid-cols-2 gap-1.5">
                                                    <input
                                                        type="text"
                                                        inputMode="numeric"
                                                        disabled={condition === 'zero'}
                                                        value={mileageMin}
                                                        onChange={(e) => setMileageMin(e.target.value)}
                                                        placeholder="حداقل"
                                                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none disabled:opacity-50"
                                                    />
                                                    <input
                                                        type="text"
                                                        inputMode="numeric"
                                                        disabled={condition === 'zero'}
                                                        value={mileageMax}
                                                        onChange={(e) => setMileageMax(e.target.value)}
                                                        placeholder="حداکثر"
                                                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none disabled:opacity-50"
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                                                <span className="text-slate-400">سریع:</span>
                                                <button type="button" onClick={() => applyYearPreset('1404', '1405')} className="text-slate-600 dark:text-slate-300 hover:text-indigo-600 cursor-pointer">
                                                    ۱۴۰۴ و ۱۴۰۵
                                                </button>
                                                <button type="button" onClick={() => applyYearPreset('1403', '1403')} className="text-slate-600 dark:text-slate-300 hover:text-indigo-600 cursor-pointer">
                                                    مدل ۱۴۰۳
                                                </button>
                                                <button type="button" onClick={() => applyYearPreset('1400', '1405')} className="text-slate-600 dark:text-slate-300 hover:text-indigo-600 cursor-pointer">
                                                    ۱۴۰۰ به بالا
                                                </button>
                                                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                                                <button type="button" onClick={() => applyMileagePreset('1', '20000')} className="text-slate-600 dark:text-slate-300 hover:text-indigo-600 cursor-pointer">
                                                    زیر ۲۰ هزار
                                                </button>
                                                <button type="button" onClick={() => applyMileagePreset('20000', '50000')} className="text-slate-600 dark:text-slate-300 hover:text-indigo-600 cursor-pointer">
                                                    ۲۰ تا ۵۰ هزار
                                                </button>
                                            </div>

                                            <button
                                                type="button"
                                                disabled={divarLoading}
                                                onClick={() => runDivarInquiry({ page: 1 })}
                                                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-60"
                                            >
                                                اعمال فیلتر
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Error */}
                                {divarError && (
                                    <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                                        <AlertCircle className="w-4 h-4 shrink-0" />
                                        <span>{divarError}</span>
                                    </div>
                                )}

                                {/* Listings Grid */}
                                {divarLoading ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                        {Array.from({ length: 6 }).map((_, i) => (
                                            <div key={i} className="space-y-2.5 animate-pulse">
                                                <div className="aspect-[4/3] rounded-xl bg-slate-100 dark:bg-slate-800" />
                                                <div className="h-3.5 bg-slate-100 dark:bg-slate-800 rounded w-3/4" />
                                                <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-1/2" />
                                            </div>
                                        ))}
                                    </div>
                                ) : sortedDivarListings.length === 0 ? (
                                    <div className="py-12 text-center space-y-2">
                                        <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                                            آگهی‌ای با این فیلترها در دیوار پیدا نشد.
                                        </p>
                                        <p className="text-xs text-slate-400">
                                            محدوده شهر، سال ساخت یا کارکرد را گسترده‌تر کنید.
                                        </p>
                                    </div>
                                ) : (
                                    <>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                            {sortedDivarListings.map((item) => {
                                                const diffVsRef =
                                                    item.priceToman && activeRefStats?.avgToman
                                                        ? ((item.priceToman - activeRefStats.avgToman) /
                                                              activeRefStats.avgToman) *
                                                          100
                                                        : null;
                                                const imgBroken = Boolean(failedImages[item.token]);

                                                return (
                                                    <article
                                                        key={item.token}
                                                        className="group rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col hover:border-slate-300 dark:hover:border-slate-600 transition"
                                                    >
                                                        {/* Photo (click opens detail modal) */}
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedListingDetail(item)}
                                                            className="relative aspect-[4/3] w-full bg-slate-100 dark:bg-slate-800 overflow-hidden block cursor-pointer"
                                                        >
                                                            {item.imageUrl && !imgBroken ? (
                                                                <img
                                                                    src={item.imageUrl}
                                                                    alt={item.title}
                                                                    loading="lazy"
                                                                    referrerPolicy="no-referrer"
                                                                    onError={() =>
                                                                        setFailedImages((prev) => ({
                                                                            ...prev,
                                                                            [item.token]: true,
                                                                        }))
                                                                    }
                                                                    className="w-full h-full object-cover group-hover:scale-[1.03] transition duration-200"
                                                                />
                                                            ) : (
                                                                <div className="w-full h-full flex items-center justify-center text-slate-400">
                                                                    <Car className="w-8 h-8 opacity-40" />
                                                                </div>
                                                            )}

                                                            {/* Subtle scrim only for photo count when multiple */}
                                                            {item.imageCount > 1 && (
                                                                <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px] font-bold flex items-center gap-1">
                                                                    <Camera className="w-3 h-3" />
                                                                    {item.imageCount.toLocaleString('fa-IR')}
                                                                </span>
                                                            )}
                                                        </button>

                                                        {/* Card Body — Minimal & Unboxed */}
                                                        <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                                                            <div className="space-y-1.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setSelectedListingDetail(item)}
                                                                    className="text-right w-full text-[13px] font-bold text-slate-900 dark:text-white line-clamp-1 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                                                                    title={item.title}
                                                                >
                                                                    {item.title}
                                                                </button>

                                                                <div className="flex items-baseline justify-between gap-2">
                                                                    <span className="text-sm font-black font-mono tabular-nums text-slate-900 dark:text-white">
                                                                        {item.priceToman
                                                                            ? `${formatTomanCompact(item.priceToman)} تومان`
                                                                            : item.priceText}
                                                                    </span>
                                                                    {diffVsRef !== null &&
                                                                        Math.abs(diffVsRef) >= 1 &&
                                                                        Math.abs(diffVsRef) <= 60 && (
                                                                            <span
                                                                                className={`text-[11px] font-mono tabular-nums font-bold shrink-0 ${
                                                                                    diffVsRef < 0
                                                                                        ? 'text-emerald-600 dark:text-emerald-400'
                                                                                        : 'text-rose-600 dark:text-rose-400'
                                                                                }`}
                                                                            >
                                                                                {diffVsRef > 0 ? '+' : ''}
                                                                                {diffVsRef.toFixed(0)}٪
                                                                            </span>
                                                                        )}
                                                                </div>

                                                                {/* Single unboxed metadata line */}
                                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                                    {[
                                                                        item.isZero
                                                                            ? 'صفر'
                                                                            : item.mileageText || null,
                                                                        item.year ? `مدل ${item.year}` : null,
                                                                    ]
                                                                        .filter(Boolean)
                                                                        .join(' · ') || 'مشخصات در جزئیات'}
                                                                </p>
                                                            </div>

                                                            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                                                <span className="truncate">
                                                                    {[item.city, item.isShowroom ? 'نمایشگاه' : 'شخصی']
                                                                        .filter(Boolean)
                                                                        .join(' · ')}
                                                                </span>
                                                                <a
                                                                    href={item.url}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="text-rose-600 dark:text-rose-400 hover:underline font-bold flex items-center gap-1 shrink-0 whitespace-nowrap"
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
                                                    className="px-5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2 transition disabled:opacity-60 cursor-pointer"
                                                >
                                                    <RefreshCw
                                                        className={`w-3.5 h-3.5 ${divarLoadingMore ? 'animate-spin' : ''}`}
                                                    />
                                                    <span>
                                                        {divarLoadingMore ? 'در حال بارگذاری...' : 'نمایش آگهی‌های بیشتر'}
                                                    </span>
                                                </button>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        )}

                        {/* TAB 2: Smart Price Recommendation */}
                        {activeTab === 'recommendation' && (
                            <PriceRecommendationPanel
                                modelName={
                                    selectedGroup?.displayName ||
                                    divarActiveTitle ||
                                    searchQuery.trim() ||
                                    'خودرو انتخاب‌شده'
                                }
                                cityLabel={selectedCity ? selectedCity.name : 'کل ایران'}
                                condition={condition}
                                yearLabel={activeYearLabel}
                                refQuotesToman={refQuotesToman}
                                refSourceCount={activeRefStats?.sourceCount || 0}
                                divarQuotesToman={divarQuotesToman}
                                onApplyApprovedPrice={onSelectApprovedPrice}
                                showToast={showToast}
                            />
                        )}

                        {/* TAB 3: Clean Reference Sources Table */}
                        {activeTab === 'sources' && (
                            <div>
                                {!selectedGroup || !activeRefStats || activeRefStats.quotes.length === 0 ? (
                                    <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                                        برای این عبارت قیمتی در مراجع ثبت نشده است.
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-right text-xs">
                                            <thead>
                                                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                                                    <th className="pb-2.5 pl-3 font-bold">مرجع</th>
                                                    <th className="pb-2.5 px-3 font-bold">نام ثبت‌شده</th>
                                                    <th className="pb-2.5 px-3 font-bold">نوع</th>
                                                    <th className="pb-2.5 px-3 font-bold text-left">قیمت (تومان)</th>
                                                    <th className="pb-2.5 px-3 font-bold text-left">اختلاف با میانگین</th>
                                                    {onSelectApprovedPrice && <th className="pb-2.5 pr-3 font-bold text-left">اقدام</th>}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                                {activeRefStats.quotes.map((q, idx) => {
                                                    const diffPct =
                                                        activeRefStats.avgToman > 0
                                                            ? ((q.priceToman - activeRefStats.avgToman) /
                                                                  activeRefStats.avgToman) *
                                                              100
                                                            : 0;
                                                    return (
                                                        <tr
                                                            key={`${q.sourceName}-${q.rawModelName}-${idx}`}
                                                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                                                        >
                                                            <td className="py-3 pl-3 font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                                                                {q.sourceName}
                                                            </td>
                                                            <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                                                                {q.rawModelName}
                                                                {q.year && (
                                                                    <span className="text-slate-400 mr-1.5">
                                                                        ({q.year})
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="py-3 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                                                {q.status}
                                                            </td>
                                                            <td className="py-3 px-3 text-left font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap" title={formatTomanFull(q.priceToman)}>
                                                                {formatTomanCompact(q.priceToman)}
                                                            </td>
                                                            <td className="py-3 px-3 text-left font-mono tabular-nums whitespace-nowrap">
                                                                {Math.abs(diffPct) < 0.5 || q.status === 'کارخانه' ? (
                                                                    <span className="text-slate-400">—</span>
                                                                ) : (
                                                                    <span
                                                                        className={
                                                                            diffPct < 0
                                                                                ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                                                                                : 'text-rose-600 dark:text-rose-400 font-bold'
                                                                        }
                                                                    >
                                                                        {diffPct > 0 ? '+' : ''}
                                                                        {diffPct.toFixed(1)}٪
                                                                    </span>
                                                                )}
                                                            </td>
                                                            {onSelectApprovedPrice && (
                                                                <td className="py-3 pr-3 text-left whitespace-nowrap">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            onSelectApprovedPrice(
                                                                                selectedGroup.displayName,
                                                                                q.sourceName,
                                                                                q.priceObj.price_rial
                                                                            )
                                                                        }
                                                                        className="text-indigo-600 dark:text-indigo-400 hover:underline font-bold inline-flex items-center gap-1 cursor-pointer"
                                                                    >
                                                                        <Plus className="w-3.5 h-3.5" />
                                                                        ثبت
                                                                    </button>
                                                                </td>
                                                            )}
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </section>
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

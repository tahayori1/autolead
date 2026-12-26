import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
    ResponsiveContainer,
    BarChart,
    Bar,
    ComposedChart,
    Line,
    XAxis,
    YAxis,
    Tooltip,
    CartesianGrid,
    Scatter,
    Cell,
    ReferenceLine,
} from 'recharts';
import {
    Search,
    RefreshCw,
    MapPin,
    Globe,
    ExternalLink,
    TrendingDown,
    TrendingUp,
    Scale,
    BarChart3,
    Target,
    Car,
    Building2,
    User,
    AlertCircle,
    ChevronDown,
    Camera,
    Sparkles,
} from 'lucide-react';
import type { ScrapedCarPrice, CarPriceStats } from '../types';
import { parseJsonResponse } from '../utils/safeJson';
import {
    mergeSimilarCarPrices,
    filterMergedCars,
    formatTomanCompact,
    formatTomanFull,
    faToEnDigits,
} from '../utils/carPriceMerger';
import { calculatePriceRecommendation } from '../utils/priceRecommendationEngine';
import DivarListingDetailModal from './DivarListingDetailModal';

interface DivarPriceAnalysisSectionProps {
    showToast?: (message: string, type: 'success' | 'error') => void;
    otherPrices?: ScrapedCarPrice[];
    allSources?: string[];
    priceStats?: CarPriceStats[];
    refreshTrigger?: number;
}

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

export const DIVAR_SUPPORTED_MODELS = [
    { key: 'کی ام سی J7', label: 'کی‌ام‌سی J7' },
    { key: 'کی ام سی X5', label: 'کی‌ام‌سی X5' },
    { key: 'کی ام سی T9', label: 'کی‌ام‌سی T9' },
    { key: 'کی ام سی T8', label: 'کی‌ام‌سی T8' },
    { key: 'جک S5', label: 'جک S5' },
    { key: 'جک J4', label: 'جک J4' },
    { key: 'دنا پلاس اتومات', label: 'دنا پلاس اتومات' },
    { key: 'تارا اتومات', label: 'تارا اتومات' },
    { key: 'شاهین', label: 'شاهین' },
    { key: 'هیوندای توسان', label: 'هیوندای توسان' },
    { key: 'پژو 207 پانوراما', label: 'پژو ۲۰۷ پانوراما' },
    { key: 'اطلس', label: 'اطلس' },
    { key: 'فیدلیتی پرستیژ', label: 'فیدلیتی پرستیژ' },
    { key: 'دیگنیتی', label: 'دیگنیتی' },
    { key: 'تیگو 8 پرومکس', label: 'تیگو ۸ پرومکس' },
];

const YEAR_OPTIONS = Array.from({ length: 16 }, (_, i) => String(1405 - i));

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
];

const PRIORITY_CITY_NAMES = [
    'تهران', 'شیراز', 'مشهد', 'اصفهان', 'کرج', 'تبریز', 'قم', 'اهواز',
    'کرمانشاه', 'ارومیه', 'رشت', 'زاهدان', 'همدان', 'کرمان', 'یزد',
];

const calcMedian = (vals: number[]): number => {
    if (!vals.length) return 0;
    const s = [...vals].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 === 0 ? Math.round((s[m - 1] + s[m]) / 2) : s[m];
};

export const DivarPriceAnalysisSection: React.FC<DivarPriceAnalysisSectionProps> = ({
    showToast,
    otherPrices = [],
    refreshTrigger = 0,
}) => {
    const [query, setQuery] = useState('کی ام سی J7');
    const [activeQuery, setActiveQuery] = useState('کی ام سی J7');
    const [condition, setCondition] = useState<'all' | 'zero' | 'used'>('all');
    const [sellerType, setSellerType] = useState<'all' | 'personal' | 'showroom'>('all');
    const [yearMin, setYearMin] = useState('');
    const [yearMax, setYearMax] = useState('');
    const [cities, setCities] = useState<DivarCity[]>(FALLBACK_CITIES);
    const [selectedCity, setSelectedCity] = useState<DivarCity | null>(null); // null = کل ایران
    const [cityOpen, setCityOpen] = useState(false);
    const [citySearch, setCitySearch] = useState('');
    const cityRef = useRef<HTMLDivElement | null>(null);

    const [listings, setListings] = useState<DivarListing[]>([]);
    const [stats, setStats] = useState<DivarStats | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [viewMode, setViewMode] = useState<'deals' | 'table'>('deals');
    const [mileageChartMode, setMileageChartMode] = useState<'scatter' | 'brackets'>('scatter');
    const [selectedListingDetail, setSelectedListingDetail] = useState<DivarListing | null>(null);

    // Merge reference prices for matching & comparison
    const mergedRefs = useMemo(() => mergeSimilarCarPrices(otherPrices), [otherPrices]);
    const matchedRefGroup = useMemo(() => {
        const hits = filterMergedCars(mergedRefs, activeQuery);
        return hits[0] || null;
    }, [mergedRefs, activeQuery]);

    // Fetch cities once
    useEffect(() => {
        let cancelled = false;
        fetch('/api/divar/cities', {
            headers: { Accept: 'application/json' },
            cache: 'no-store',
        })
            .then((r) => parseJsonResponse(r, 'دریافت شهرهای دیوار'))
            .then((d) => {
                if (!cancelled && Array.isArray(d?.cities) && d.cities.length > 0) {
                    setCities(d.cities);
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (cityRef.current && !cityRef.current.contains(e.target as Node)) {
                setCityOpen(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const filteredCities = useMemo(() => {
        const q = citySearch.trim().toLowerCase();
        if (!q) return cities.slice(0, 50);
        return cities
            .filter((c) => c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q))
            .slice(0, 50);
    }, [cities, citySearch]);

    const fetchAnalysis = useCallback(
        async (
            override?: Partial<{
                q: string;
                cityId: string;
                condition: 'all' | 'zero' | 'used';
                sellerType: 'all' | 'personal' | 'showroom';
                yearMin: string;
                yearMax: string;
            }>
        ) => {
            const qVal = (override?.q ?? query).trim();
            if (!qVal) return;
            const cVal = override?.cityId ?? (selectedCity ? selectedCity.id : 'all');
            const condVal = override?.condition ?? condition;
            const sellerVal = override?.sellerType ?? sellerType;
            const yMinVal = (override?.yearMin ?? yearMin).trim();
            const yMaxVal = (override?.yearMax ?? yearMax).trim();

            setLoading(true);
            setError(null);
            try {
                const params = new URLSearchParams({
                    q: qVal,
                    cityId: cVal,
                    condition: condVal,
                    sellerType: sellerVal,
                    page: '1',
                    pages: '3', // up to ~72 real listings for crisp analysis
                });
                if (yMinVal) params.set('yearMin', faToEnDigits(yMinVal));
                if (yMaxVal) params.set('yearMax', faToEnDigits(yMaxVal));

                const res = await fetch(`/api/divar/search?${params.toString()}`, {
                    headers: { Accept: 'application/json' },
                    cache: 'no-store',
                });
                const data = await parseJsonResponse(res, 'تحلیل زنده دیوار');

                setListings(Array.isArray(data.listings) ? data.listings : []);
                setStats(data.stats || null);
                setActiveQuery(qVal);
            } catch (err) {
                const msg = err instanceof Error ? err.message : 'خطا در دریافت تحلیل زنده دیوار';
                setError(msg);
                showToast?.(msg, 'error');
            } finally {
                setLoading(false);
            }
        },
        [query, selectedCity, condition, sellerType, yearMin, yearMax, showToast]
    );

    useEffect(() => {
        fetchAnalysis();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refreshTrigger]);

    // Filter clean priced ads for charts & insights (drop obvious down-payment noise)
    const cleanPricedListings = useMemo(() => {
        const numeric = listings.filter(
            (l): l is DivarListing & { priceToman: number } =>
                typeof l.priceToman === 'number' && l.priceToman >= 150_000_000
        );
        if (numeric.length < 5) return numeric;
        const med = calcMedian(numeric.map((l) => l.priceToman));
        return numeric.filter((l) => l.priceToman >= med * 0.45 && l.priceToman <= med * 2.2);
    }, [listings]);

    // Price Recommendation combining Divar + Reference Sites
    const recommendation = useMemo(() => {
        const refQuotes = matchedRefGroup
            ? matchedRefGroup.allQuotes
                  .filter((q) => q.status !== 'کارخانه')
                  .map((q) => q.priceToman)
            : [];
        return calculatePriceRecommendation({
            modelName: matchedRefGroup?.displayName || activeQuery,
            cityLabel: selectedCity ? selectedCity.name : 'کل ایران',
            condition,
            yearLabel:
                yearMin && yearMax
                    ? yearMin === yearMax
                        ? `مدل ${yearMin}`
                        : `${yearMin}-${yearMax}`
                    : yearMin
                    ? `${yearMin}+`
                    : undefined,
            refQuotesToman: refQuotes,
            refSourceCount: matchedRefGroup?.sourceCount || 0,
            divarQuotesToman: cleanPricedListings.map((l) => l.priceToman),
            manualQuotes: [],
            strategy: 'fair_market',
            adjustmentPct: 0,
        });
    }, [matchedRefGroup, activeQuery, selectedCity, condition, yearMin, yearMax, cleanPricedListings]);

    // 1. Histogram buckets
    const histogramData = useMemo(() => {
        if (cleanPricedListings.length === 0) return [];
        const prices = cleanPricedListings.map((l) => l.priceToman).sort((a, b) => a - b);
        const min = prices[0];
        const max = prices[prices.length - 1];
        if (min === max) {
            return [{ label: formatTomanCompact(min), count: prices.length, isMedianBand: true }];
        }
        const bucketCount = Math.min(7, Math.max(4, Math.round(Math.sqrt(prices.length))));
        const step = (max - min) / bucketCount;
        const med = stats?.medianToman || calcMedian(prices);
        const buckets = Array.from({ length: bucketCount }, (_, i) => {
            const lo = min + i * step;
            const hi = i === bucketCount - 1 ? max + 1 : lo + step;
            const count = prices.filter((p) => p >= lo && p < hi).length;
            return {
                label: formatTomanCompact((lo + Math.min(hi, max)) / 2),
                range: `${formatTomanCompact(lo)} تا ${formatTomanCompact(Math.min(hi, max))}`,
                count,
                isMedianBand: med >= lo && med < hi,
            };
        });
        return buckets;
    }, [cleanPricedListings, stats]);

    // 2. Enhanced Mileage vs Price analytics (auto-scaled domain + linear regression + bracket medians)
    const mileageAnalytics = useMemo(() => {
        const points = cleanPricedListings
            .filter((l) => l.mileageKm !== null && l.mileageKm >= 0 && l.mileageKm <= 400_000)
            .map((l) => ({
                listing: l,
                km: l.mileageKm as number,
                kmLabel: l.isZero
                    ? 'صفر کیلومتر'
                    : `${(l.mileageKm as number).toLocaleString('fa-IR')} کیلومتر`,
                priceToman: l.priceToman,
                priceM: Number((l.priceToman / 1_000_000).toFixed(1)),
                title: l.title,
                city: l.city,
                isZero: l.isZero,
                isShowroom: l.isShowroom,
                year: l.year,
            }));

        if (points.length === 0) {
            return {
                points: [] as typeof points,
                trendLine: [] as Array<{ km: number; trendPriceM: number }>,
                yDomain: [0, 1000] as [number, number],
                xMax: 100_000,
                dropPer10kToman: null as number | null,
                brackets: [] as Array<{ label: string; count: number; medianToman: number; medianM: number }>,
            };
        }

        const priceVals = points.map((p) => p.priceM);
        const minP = Math.min(...priceVals);
        const maxP = Math.max(...priceVals);
        const spread = Math.max(maxP - minP, minP * 0.08, 20);
        const yMin = Math.max(0, Math.floor((minP - spread * 0.14) / 10) * 10);
        const yMax = Math.ceil((maxP + spread * 0.14) / 10) * 10;

        const maxKm = Math.max(...points.map((p) => p.km), 10_000);
        const xMax = Math.ceil(maxKm / 10_000) * 10_000;

        // Simple linear regression for price trendline (requires >= 4 distinct points)
        let trendLine: Array<{ km: number; trendPriceM: number }> = [];
        let dropPer10kToman: number | null = null;
        if (points.length >= 4) {
            const n = points.length;
            const sumX = points.reduce((s, p) => s + p.km, 0);
            const sumY = points.reduce((s, p) => s + p.priceM, 0);
            const sumXY = points.reduce((s, p) => s + p.km * p.priceM, 0);
            const sumX2 = points.reduce((s, p) => s + p.km * p.km, 0);
            const denom = n * sumX2 - sumX * sumX;
            if (denom > 0) {
                const slope = (n * sumXY - sumX * sumY) / denom; // million Toman per km
                const intercept = (sumY - slope * sumX) / n;
                const minKm = Math.min(...points.map((p) => p.km));
                const endKm = Math.max(...points.map((p) => p.km));
                if (endKm > minKm) {
                    const startVal = Math.max(yMin, Math.min(yMax, intercept + slope * minKm));
                    const endVal = Math.max(yMin, Math.min(yMax, intercept + slope * endKm));
                    trendLine = [
                        { km: minKm, trendPriceM: Number(startVal.toFixed(1)) },
                        { km: endKm, trendPriceM: Number(endVal.toFixed(1)) },
                    ];
                    const per10k = slope * 10_000 * 1_000_000; // Toman per 10,000 km
                    if (Number.isFinite(per10k) && Math.abs(per10k) >= 1_000_000) {
                        dropPer10kToman = Math.round(per10k);
                    }
                }
            }
        }

        // Mileage bracket medians for fast scannable comparison
        const bracketDefs = [
            { label: 'صفر', min: 0, max: 0 },
            { label: '۱ تا ۲۰ هزار', min: 1, max: 20_000 },
            { label: '۲۰ تا ۴۰ هزار', min: 20_001, max: 40_000 },
            { label: '۴۰ تا ۷۰ هزار', min: 40_001, max: 70_000 },
            { label: '۷۰ تا ۱۰۰ هزار', min: 70_001, max: 100_000 },
            { label: 'بالای ۱۰۰ هزار', min: 100_001, max: 500_000 },
        ];
        const brackets = bracketDefs
            .map((b) => {
                const matched = points
                    .filter((p) => p.km >= b.min && p.km <= b.max)
                    .map((p) => p.priceToman);
                if (matched.length === 0) return null;
                const med = calcMedian(matched);
                return {
                    label: b.label,
                    count: matched.length,
                    medianToman: med,
                    medianM: Number((med / 1_000_000).toFixed(1)),
                };
            })
            .filter((b): b is NonNullable<typeof b> => b !== null);

        return {
            points,
            trendLine,
            yDomain: [yMin, yMax] as [number, number],
            xMax,
            dropPer10kToman,
            brackets,
        };
    }, [cleanPricedListings]);

    // 3. City & Seller breakdown (prioritize Tehran & Shiraz then population order on ties)
    const cityBreakdown = useMemo(() => {
        const map = new Map<string, number[]>();
        for (const l of cleanPricedListings) {
            if (!l.city) continue;
            const arr = map.get(l.city) || [];
            arr.push(l.priceToman);
            map.set(l.city, arr);
        }
        return Array.from(map.entries())
            .map(([city, vals]) => ({
                city,
                count: vals.length,
                median: calcMedian(vals),
            }))
            .sort((a, b) => {
                const pa = PRIORITY_CITY_NAMES.indexOf(a.city);
                const pb = PRIORITY_CITY_NAMES.indexOf(b.city);
                if (b.count !== a.count) return b.count - a.count;
                if (pa !== -1 && pb !== -1) return pa - pb;
                if (pa !== -1) return -1;
                if (pb !== -1) return 1;
                return a.city.localeCompare(b.city, 'fa-IR');
            })
            .slice(0, 6);
    }, [cleanPricedListings]);

    const sellerStats = useMemo(() => {
        const priv = cleanPricedListings.filter((l) => !l.isShowroom).map((l) => l.priceToman);
        const show = cleanPricedListings.filter((l) => l.isShowroom).map((l) => l.priceToman);
        return {
            privateCount: priv.length,
            privateMedian: calcMedian(priv),
            showroomCount: show.length,
            showroomMedian: calcMedian(show),
        };
    }, [cleanPricedListings]);

    // Top deals (lowest clean priced listings relative to median)
    const bestDeals = useMemo(() => {
        return [...cleanPricedListings]
            .sort((a, b) => a.priceToman - b.priceToman)
            .slice(0, 6);
    }, [cleanPricedListings]);

    const medianVsRefPct = useMemo(() => {
        if (!stats?.medianToman || !matchedRefGroup?.avgToman) return null;
        return ((stats.medianToman - matchedRefGroup.avgToman) / matchedRefGroup.avgToman) * 100;
    }, [stats, matchedRefGroup]);

    return (
        <div className="space-y-5">
            {/* Clean Single-Row Control Bar */}
            <section className="rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 shadow-sm p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                        <BarChart3 className="w-5 h-5 text-rose-600" />
                        <span>تحلیل ساده و سریع قیمت دیوار</span>
                    </h2>
                    {matchedRefGroup && (
                        <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                            میانگین {matchedRefGroup.sourceCount.toLocaleString('fa-IR')} مرجع:{' '}
                            <strong className="font-mono">{formatTomanCompact(matchedRefGroup.avgToman)} تومان</strong>
                        </span>
                    )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                    <div className="md:col-span-4 relative">
                        <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') fetchAnalysis();
                            }}
                            placeholder="مدل خودرو... (مثلاً: کی ام سی J7)"
                            className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold outline-none focus:ring-2 focus:ring-rose-500"
                        />
                    </div>

                    {/* City selector */}
                    <div className="md:col-span-2 relative" ref={cityRef}>
                        <button
                            type="button"
                            onClick={() => setCityOpen((v) => !v)}
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold flex items-center justify-between gap-1 cursor-pointer"
                        >
                            <span className="flex items-center gap-1 truncate">
                                {selectedCity ? (
                                    <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                ) : (
                                    <Globe className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                )}
                                {selectedCity ? selectedCity.name : 'کل ایران'}
                            </span>
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        </button>
                        {cityOpen && (
                            <div className="absolute z-40 mt-1 w-56 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-xl p-2 space-y-1.5">
                                <input
                                    type="text"
                                    value={citySearch}
                                    onChange={(e) => setCitySearch(e.target.value)}
                                    placeholder="جستجوی شهر..."
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs outline-none"
                                    autoFocus
                                />
                                <div className="max-h-48 overflow-y-auto space-y-0.5">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedCity(null);
                                            setCityOpen(false);
                                            fetchAnalysis({ cityId: 'all' });
                                        }}
                                        className="w-full text-right px-2.5 py-1.5 rounded-lg text-xs font-black hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 flex items-center gap-1 cursor-pointer"
                                    >
                                        <Globe className="w-3.5 h-3.5" /> کل ایران
                                    </button>
                                    {filteredCities.map((c) => (
                                        <button
                                            key={c.id}
                                            type="button"
                                            onClick={() => {
                                                setSelectedCity(c);
                                                setCityOpen(false);
                                                fetchAnalysis({ cityId: c.id });
                                            }}
                                            className="w-full text-right px-2.5 py-1.5 rounded-lg text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                                        >
                                            {c.name}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Condition */}
                    <div className="md:col-span-2 grid grid-cols-3 gap-0.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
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
                                    fetchAnalysis({ condition: opt.id });
                                }}
                                className={`py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer ${
                                    condition === opt.id
                                        ? 'bg-rose-600 text-white shadow-xs'
                                        : 'text-slate-600 dark:text-slate-400'
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    {/* Year range */}
                    <div className="md:col-span-2 grid grid-cols-2 gap-1">
                        <select
                            value={yearMin}
                            onChange={(e) => setYearMin(e.target.value)}
                            className="px-2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[11px] font-bold outline-none"
                        >
                            <option value="">از سال</option>
                            {YEAR_OPTIONS.map((y) => (
                                <option key={y} value={y}>{y}</option>
                            ))}
                        </select>
                        <select
                            value={yearMax}
                            onChange={(e) => setYearMax(e.target.value)}
                            className="px-2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[11px] font-bold outline-none"
                        >
                            <option value="">تا سال</option>
                            {YEAR_OPTIONS.map((y) => (
                                <option key={y} value={y}>{y}</option>
                            ))}
                        </select>
                    </div>

                    <div className="md:col-span-2">
                        <button
                            type="button"
                            disabled={loading}
                            onClick={() => fetchAnalysis()}
                            className="w-full py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm transition disabled:opacity-60 cursor-pointer"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                            تحلیل زنده
                        </button>
                    </div>
                </div>

                {/* Seller Type Separation & Quick Models */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-700/60">
                    <div className="flex flex-wrap items-center gap-1.5">
                        {DIVAR_SUPPORTED_MODELS.slice(0, 10).map((m) => (
                            <button
                                key={m.key}
                                type="button"
                                onClick={() => {
                                    setQuery(m.key);
                                    fetchAnalysis({ q: m.key });
                                }}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                                    activeQuery === m.key
                                        ? 'bg-rose-600 text-white border-rose-600'
                                        : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-rose-300'
                                }`}
                            >
                                {m.label}
                            </button>
                        ))}
                    </div>

                    <div
                        className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0"
                        role="group"
                        aria-label="جداسازی فروشنده شخصی و نمایشگاه"
                    >
                        {(
                            [
                                { id: 'all', label: 'همه' },
                                { id: 'personal', label: 'شخصی' },
                                { id: 'showroom', label: 'نمایشگاه' },
                            ] as const
                        ).map((opt) => (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                    setSellerType(opt.id);
                                    fetchAnalysis({ sellerType: opt.id });
                                }}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap transition cursor-pointer ${
                                    sellerType === opt.id
                                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                </div>
            </section>

            {error && (
                <div className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3.5 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {error}
                </div>
            )}

            {/* 4 Clean Essential KPI Cards */}
            {stats && stats.totalListings > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="rounded-2xl bg-gradient-to-br from-indigo-600 to-indigo-700 text-white p-4 shadow-sm space-y-1">
                        <span className="text-[11px] font-bold text-indigo-100 flex items-center gap-1">
                            <Target className="w-4 h-4" />
                            پیشنهاد قیمت منصفانه
                        </span>
                        <div className="text-xl font-black font-mono">
                            {formatTomanCompact(recommendation.fairMarketToman || stats.medianToman)} تومان
                        </div>
                        <div className="text-[10px] text-indigo-100">
                            سقف خرید: {formatTomanCompact(recommendation.suggestedBuyToman)} • اطمینان {recommendation.confidenceScore.toLocaleString('fa-IR')}٪
                        </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-xs space-y-1">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                            <Scale className="w-4 h-4 text-rose-500" />
                            میانه واقعی دیوار
                        </span>
                        <div className="text-xl font-black font-mono text-slate-900 dark:text-white">
                            {formatTomanCompact(stats.medianToman)} تومان
                        </div>
                        <div className="text-[10px] font-bold">
                            {medianVsRefPct !== null ? (
                                <span
                                    className={
                                        medianVsRefPct <= 0
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                    }
                                >
                                    {Math.abs(medianVsRefPct).toFixed(1)}٪{' '}
                                    {medianVsRefPct <= 0 ? 'ارزان‌تر از مراجع' : 'گران‌تر از مراجع'}
                                </span>
                            ) : (
                                <span className="text-slate-400">میانگین: {formatTomanCompact(stats.avgToman)}</span>
                            )}
                        </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-xs space-y-1">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                            <TrendingUp className="w-4 h-4 text-emerald-500" />
                            بازه رایج بازار (کف تا سقف)
                        </span>
                        <div className="text-lg font-black font-mono text-slate-900 dark:text-white">
                            {formatTomanCompact(stats.p25Toman || stats.minToman)} تا{' '}
                            {formatTomanCompact(stats.p75Toman || stats.maxToman)}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                            کل بازه: {formatTomanCompact(stats.minToman)} – {formatTomanCompact(stats.maxToman)}
                        </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-xs space-y-1">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                            <Sparkles className="w-4 h-4 text-amber-500" />
                            نمونه تحلیل‌شده
                        </span>
                        <div className="text-xl font-black text-slate-900 dark:text-white">
                            {cleanPricedListings.length.toLocaleString('fa-IR')} آگهی معتبر
                        </div>
                        <div className="text-[10px] text-slate-400">
                            از مجموع {stats.totalListings.toLocaleString('fa-IR')} آگهی دریافت‌شده ({selectedCity ? selectedCity.name : 'کل ایران'})
                        </div>
                    </div>
                </div>
            )}

            {/* 2 Clean Visual Charts */}
            {!loading && cleanPricedListings.length > 0 && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Chart 1: Price Distribution */}
                    <section className="rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-xs space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-black text-slate-800 dark:text-white">
                                توزیع قیمت آگهی‌های دیوار (میله پررنگ = محدوده اصلی بازار)
                            </h3>
                        </div>
                        <div className="h-64 w-full" dir="ltr">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={histogramData} margin={{ top: 10, right: 10, left: -15, bottom: 5 }}>
                                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                                    <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                                    <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                                    <Tooltip
                                        formatter={(val: any) => [`${val} آگهی`, 'تعداد']}
                                        labelFormatter={(l, payload) => payload?.[0]?.payload?.range || l}
                                    />
                                    <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                                        {histogramData.map((entry, idx) => (
                                            <Cell
                                                key={idx}
                                                fill={entry.isMedianBand ? '#e11d48' : '#6366f1'}
                                                fillOpacity={entry.isMedianBand ? 0.95 : 0.55}
                                            />
                                        ))}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </section>

                    {/* Chart 2: Enhanced Mileage vs Price (Auto-scaled + Trendline + Bracket Medians) */}
                    <section className="rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-xs space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5 min-w-0">
                                <h3 className="text-xs font-black text-slate-800 dark:text-white">
                                    رابطه قیمت و کارکرد
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {mileageAnalytics.dropPer10kToman !== null && mileageAnalytics.dropPer10kToman < 0
                                        ? `میانگین افت قیمت: حدود ${formatTomanCompact(Math.abs(mileageAnalytics.dropPer10kToman))} تومان به‌ازای هر ۱۰ هزار کیلومتر`
                                        : 'کلیک روی هر نقطه جزئیات و اطلاعات تماس آگهی را باز می‌کند'}
                                </p>
                            </div>

                            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setMileageChartMode('scatter')}
                                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap transition cursor-pointer ${
                                        mileageChartMode === 'scatter'
                                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                            : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                >
                                    پراکندگی + روند
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setMileageChartMode('brackets')}
                                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap transition cursor-pointer ${
                                        mileageChartMode === 'brackets'
                                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                            : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                >
                                    بازه کارکرد
                                </button>
                            </div>
                        </div>

                        {mileageAnalytics.points.length === 0 ? (
                            <div className="h-64 flex items-center justify-center text-xs text-slate-400">
                                داده کارکرد برای رسم نمودار کافی نیست.
                            </div>
                        ) : mileageChartMode === 'scatter' ? (
                            <>
                                <div className="h-64 w-full" dir="ltr">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <ComposedChart margin={{ top: 10, right: 16, left: 6, bottom: 10 }}>
                                            <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.22} />
                                            <XAxis
                                                type="number"
                                                dataKey="km"
                                                domain={[0, mileageAnalytics.xMax]}
                                                tickFormatter={(v) =>
                                                    v === 0
                                                        ? 'صفر'
                                                        : `${Math.round(v / 1000).toLocaleString('fa-IR')}k`
                                                }
                                                tick={{ fontSize: 10 }}
                                            />
                                            <YAxis
                                                type="number"
                                                dataKey="priceM"
                                                domain={mileageAnalytics.yDomain}
                                                width={66}
                                                tickFormatter={(v) => formatTomanCompact(Number(v) * 1_000_000)}
                                                tick={{ fontSize: 10 }}
                                            />
                                            {stats?.medianToman ? (
                                                <ReferenceLine
                                                    y={Number((stats.medianToman / 1_000_000).toFixed(1))}
                                                    stroke="#e11d48"
                                                    strokeDasharray="4 4"
                                                    strokeOpacity={0.7}
                                                />
                                            ) : null}
                                            <Tooltip
                                                cursor={{ strokeDasharray: '3 3' }}
                                                content={({ active, payload }) => {
                                                    if (!active || !payload?.length) return null;
                                                    const raw = payload.find((p) => p.payload?.listing)?.payload;
                                                    if (!raw) return null;
                                                    return (
                                                        <div
                                                            dir="rtl"
                                                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2.5 text-xs space-y-1 max-w-[240px]"
                                                        >
                                                            <div className="font-bold text-slate-900 dark:text-white line-clamp-1">
                                                                {raw.title}
                                                            </div>
                                                            <div className="font-mono tabular-nums font-black text-rose-600 dark:text-rose-400">
                                                                {formatTomanCompact(raw.priceToman)} تومان
                                                            </div>
                                                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                                                {raw.kmLabel}
                                                                {raw.year ? ` · مدل ${raw.year}` : ''}
                                                                {raw.city ? ` · ${raw.city}` : ''}
                                                                {` · ${raw.isShowroom ? 'نمایشگاه' : 'شخصی'}`}
                                                            </div>
                                                        </div>
                                                    );
                                                }}
                                            />
                                            {mileageAnalytics.trendLine.length === 2 && (
                                                <Line
                                                    data={mileageAnalytics.trendLine}
                                                    type="linear"
                                                    dataKey="trendPriceM"
                                                    stroke="#6366f1"
                                                    strokeWidth={2}
                                                    strokeDasharray="6 4"
                                                    dot={false}
                                                    activeDot={false}
                                                    isAnimationActive={false}
                                                />
                                            )}
                                            <Scatter
                                                data={mileageAnalytics.points}
                                                onClick={(point: any) => {
                                                    const lst = point?.listing || point?.payload?.listing;
                                                    if (lst) setSelectedListingDetail(lst);
                                                }}
                                                className="cursor-pointer"
                                            >
                                                {mileageAnalytics.points.map((entry, idx) => (
                                                    <Cell
                                                        key={idx}
                                                        fill={
                                                            entry.isZero
                                                                ? '#10b981'
                                                                : entry.isShowroom
                                                                ? '#f59e0b'
                                                                : '#6366f1'
                                                        }
                                                        fillOpacity={0.85}
                                                    />
                                                ))}
                                            </Scatter>
                                        </ComposedChart>
                                    </ResponsiveContainer>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                                    <span><strong className="text-emerald-600">●</strong> صفر</span>
                                    <span><strong className="text-indigo-600">●</strong> کارکرده شخصی</span>
                                    <span><strong className="text-amber-500">●</strong> نمایشگاه</span>
                                    <span><strong className="text-indigo-500">╌</strong> خط روند بازار</span>
                                    <span><strong className="text-rose-500">╌</strong> میانه</span>
                                </div>
                            </>
                        ) : (
                            <div className="h-64 w-full" dir="ltr">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart
                                        data={mileageAnalytics.brackets}
                                        margin={{ top: 10, right: 16, left: 6, bottom: 10 }}
                                    >
                                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.22} />
                                        <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                                        <YAxis
                                            domain={mileageAnalytics.yDomain}
                                            width={66}
                                            tickFormatter={(v) => formatTomanCompact(Number(v) * 1_000_000)}
                                            tick={{ fontSize: 10 }}
                                        />
                                        <Tooltip
                                            formatter={(val: any, _name: any, item: any) => [
                                                `${formatTomanCompact(Number(val) * 1_000_000)} تومان (${(item?.payload?.count || 0).toLocaleString('fa-IR')} آگهی)`,
                                                'میانه قیمت',
                                            ]}
                                        />
                                        <Bar dataKey="medianM" radius={[8, 8, 0, 0]} maxBarSize={52}>
                                            {mileageAnalytics.brackets.map((entry, idx) => (
                                                <Cell
                                                    key={entry.label}
                                                    fill={idx === 0 ? '#10b981' : '#6366f1'}
                                                    fillOpacity={0.88}
                                                />
                                            ))}
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </section>
                </div>
            )}

            {/* Compact City & Seller Comparison Row */}
            {!loading && cleanPricedListings.length > 0 && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-8 rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-xs space-y-2.5">
                        <h3 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                            <MapPin className="w-4 h-4 text-rose-500" />
                            مقایسه میانه قیمت بین شهرها
                        </h3>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {cityBreakdown.map((c) => (
                                <button
                                    key={c.city}
                                    type="button"
                                    onClick={() => {
                                        const found = cities.find((x) => x.name === c.city);
                                        if (found) {
                                            setSelectedCity(found);
                                            fetchAnalysis({ cityId: found.id });
                                        }
                                    }}
                                    className="rounded-xl border border-slate-200/80 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 p-2.5 text-right hover:border-rose-300 transition cursor-pointer"
                                >
                                    <div className="flex items-center justify-between gap-1 text-xs font-black text-slate-800 dark:text-white">
                                        <span>{c.city}</span>
                                        <span className="text-[10px] font-bold text-slate-400">
                                            {c.count.toLocaleString('fa-IR')} آگهی
                                        </span>
                                    </div>
                                    <div className="text-xs font-mono font-black text-rose-600 dark:text-rose-400 mt-1">
                                        {formatTomanCompact(c.median)} تومان
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="lg:col-span-4 rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-xs space-y-2.5">
                        <h3 className="text-xs font-black text-slate-800 dark:text-white">
                            مقایسه فروشنده شخصی و نمایشگاه
                        </h3>
                        <div className="space-y-2">
                            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 p-3 flex items-center justify-between">
                                <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                                    <User className="w-4 h-4" /> شخصی ({sellerStats.privateCount.toLocaleString('fa-IR')})
                                </span>
                                <span className="text-sm font-black font-mono text-emerald-900 dark:text-emerald-100">
                                    {sellerStats.privateMedian ? formatTomanCompact(sellerStats.privateMedian) : '-'}
                                </span>
                            </div>
                            <div className="rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60 p-3 flex items-center justify-between">
                                <span className="text-xs font-bold text-indigo-800 dark:text-indigo-300 flex items-center gap-1.5">
                                    <Building2 className="w-4 h-4" /> نمایشگاه ({sellerStats.showroomCount.toLocaleString('fa-IR')})
                                </span>
                                <span className="text-sm font-black font-mono text-indigo-900 dark:text-indigo-100">
                                    {sellerStats.showroomMedian ? formatTomanCompact(sellerStats.showroomMedian) : '-'}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Best Deals Cards OR Compact Table */}
            <section className="rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                        <TrendingDown className="w-4 h-4 text-emerald-600" />
                        {viewMode === 'deals'
                            ? 'مناسب‌ترین آگهی‌های فعلی دیوار (کمترین قیمت معتبر)'
                            : `جدول خلاصه آگهی‌ها (${cleanPricedListings.length.toLocaleString('fa-IR')} مورد)`}
                    </h3>
                    <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
                        <button
                            type="button"
                            onClick={() => setViewMode('deals')}
                            className={`px-3 py-1 rounded-lg text-[11px] font-black cursor-pointer ${
                                viewMode === 'deals'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                    : 'text-slate-500'
                            }`}
                        >
                            بهترین قیمت‌ها
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('table')}
                            className={`px-3 py-1 rounded-lg text-[11px] font-black cursor-pointer ${
                                viewMode === 'table'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                    : 'text-slate-500'
                            }`}
                        >
                            جدول کامل
                        </button>
                    </div>
                </div>

                {loading ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {Array.from({ length: 3 }).map((_, i) => (
                            <div key={i} className="h-52 rounded-2xl bg-slate-100 dark:bg-slate-700/60 animate-pulse" />
                        ))}
                    </div>
                ) : cleanPricedListings.length === 0 ? (
                    <div className="py-10 text-center text-xs font-bold text-slate-400">
                        آگهی معتبری برای تحلیل پیدا نشد. فیلتر سال یا شهر را گسترده‌تر کنید.
                    </div>
                ) : viewMode === 'deals' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {bestDeals.map((item) => {
                            const diffPct = stats?.medianToman
                                ? ((item.priceToman - stats.medianToman) / stats.medianToman) * 100
                                : 0;
                            return (
                                <button
                                    key={item.token}
                                    type="button"
                                    onClick={() => setSelectedListingDetail(item)}
                                    className="group text-right rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50/40 dark:bg-slate-900/40 hover:border-emerald-400 hover:shadow-md transition flex flex-col cursor-pointer"
                                >
                                    <div className="relative aspect-[16/10] bg-slate-200 dark:bg-slate-800 overflow-hidden w-full">
                                        {item.imageUrl ? (
                                            <img
                                                src={item.imageUrl}
                                                alt={item.title}
                                                loading="lazy"
                                                className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                                            />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center text-slate-400">
                                                <Car className="w-8 h-8 opacity-40" />
                                            </div>
                                        )}
                                        <span
                                            className={`absolute top-2 right-2 px-2 py-0.5 rounded-lg text-[10px] font-black ${
                                                item.isZero
                                                    ? 'bg-emerald-600 text-white'
                                                    : 'bg-slate-900/80 text-white'
                                            }`}
                                        >
                                            {item.isZero ? 'صفر' : item.mileageText || 'کارکرده'}
                                        </span>
                                        {item.imageCount > 0 && (
                                            <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/65 text-white text-[10px] font-bold flex items-center gap-1">
                                                <Camera className="w-3 h-3" /> {item.imageCount.toLocaleString('fa-IR')}
                                            </span>
                                        )}
                                    </div>
                                    <div className="p-3 space-y-1.5 flex-1 flex flex-col justify-between w-full">
                                        <div className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">
                                            {item.title}
                                        </div>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-400">
                                                {formatTomanCompact(item.priceToman)} تومان
                                            </span>
                                            {diffPct <= -1 && (
                                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-black">
                                                    {Math.abs(diffPct).toFixed(0)}٪ زیر میانه
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1 border-t border-slate-200/60 dark:border-slate-800">
                                            <span>{[item.city, item.year && `مدل ${item.year}`].filter(Boolean).join(' • ')}</span>
                                            <span className="flex items-center gap-0.5 font-bold text-indigo-600 dark:text-indigo-400">
                                                مشاهده مشخصات
                                            </span>
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <div className="overflow-x-auto max-h-96">
                        <table className="w-full text-xs text-right border-collapse">
                            <thead className="sticky top-0 bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
                                <tr>
                                    <th className="p-2.5">عنوان آگهی</th>
                                    <th className="p-2.5">قیمت (تومان)</th>
                                    <th className="p-2.5">کارکرد</th>
                                    <th className="p-2.5">شهر</th>
                                    <th className="p-2.5">فروشنده</th>
                                    <th className="p-2.5 text-center">لینک</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                                {[...cleanPricedListings]
                                    .sort((a, b) => a.priceToman - b.priceToman)
                                    .map((item) => (
                                        <tr
                                            key={item.token}
                                            onClick={() => setSelectedListingDetail(item)}
                                            className="hover:bg-slate-50 dark:hover:bg-slate-700/30 cursor-pointer"
                                        >
                                            <td className="p-2.5 font-bold text-slate-900 dark:text-white max-w-[260px] truncate">
                                                {item.title}
                                            </td>
                                            <td className="p-2.5 font-mono font-black text-rose-700 dark:text-rose-400 whitespace-nowrap">
                                                {formatTomanFull(item.priceToman)}
                                            </td>
                                            <td className="p-2.5 whitespace-nowrap">
                                                {item.isZero ? 'صفر' : item.mileageText || '-'}
                                            </td>
                                            <td className="p-2.5 whitespace-nowrap">{item.city || '-'}</td>
                                            <td className="p-2.5 whitespace-nowrap">
                                                {item.isShowroom ? 'نمایشگاه' : 'شخصی'}
                                            </td>
                                            <td className="p-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                                                <a
                                                    href={item.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="text-rose-600 hover:underline inline-flex items-center gap-0.5 font-bold"
                                                >
                                                    دیوار <ExternalLink className="w-3 h-3" />
                                                </a>
                                            </td>
                                        </tr>
                                    ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            <DivarListingDetailModal
                listing={selectedListingDetail}
                referenceAvgToman={matchedRefGroup?.avgToman || null}
                onClose={() => setSelectedListingDetail(null)}
                showToast={showToast}
            />
        </div>
    );
};

export default DivarPriceAnalysisSection;

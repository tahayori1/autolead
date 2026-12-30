import React, { useEffect, useMemo, useState } from 'react';
import {
    ResponsiveContainer,
    BarChart,
    Bar,
    AreaChart,
    Area,
    PieChart,
    Pie,
    Cell,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
} from 'recharts';
import {
    BarChart3,
    TrendingUp,
    Users,
    ShieldCheck,
    Lock,
    RefreshCw,
    Calendar,
    Award,
    AlertCircle,
    ArrowUpDown,
} from 'lucide-react';
import {
    CommissionAnalyticsResponse,
    getCommissionAnalytics,
} from '../../services/commissionServerClient';

const PIE_COLORS = ['#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#f43f5e', '#14b8a6'];

const fmtNum = (n?: number) => new Intl.NumberFormat('fa-IR').format(Math.round(Number(n || 0)));
const fmtTomanShort = (rial?: number) => {
    const toman = Math.round(Number(rial || 0) / 10);
    if (toman >= 1_000_000_000) return `${(toman / 1_000_000_000).toFixed(2)} م.ت`;
    if (toman >= 1_000_000) return `${(toman / 1_000_000).toFixed(1)} م`;
    return `${fmtNum(toman)} ت`;
};

interface Props {
    canViewAmounts: boolean;
    accessTier: string;
}

export const CommissionCrossPeriodAnalytics: React.FC<Props> = ({ canViewAmounts, accessTier }) => {
    const [data, setData] = useState<CommissionAnalyticsResponse | null>(null);
    const [selectedPeriodIds, setSelectedPeriodIds] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [sortBy, setSortBy] = useState<'commission' | 'deals' | 'volume'>(
        canViewAmounts ? 'commission' : 'deals'
    );
    const [personSearch, setPersonSearch] = useState('');

    const fetchData = async (periods: string[]) => {
        setLoading(true);
        setError(null);
        try {
            const res = await getCommissionAnalytics(periods.length === 0 ? 'all' : periods);
            setData(res);
        } catch (err: any) {
            setError(err?.message || 'خطا در دریافت گزارش');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData(selectedPeriodIds);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const togglePeriod = (id: string) => {
        const next = selectedPeriodIds.includes(id)
            ? selectedPeriodIds.filter((p) => p !== id)
            : [...selectedPeriodIds, id];
        setSelectedPeriodIds(next);
        fetchData(next);
    };

    const selectAllPeriods = () => {
        setSelectedPeriodIds([]);
        fetchData([]);
    };

    const showMoney = Boolean(data?.canViewAmounts && canViewAmounts);

    const periodChartData = useMemo(() => {
        return (data?.byPeriod || []).map((p) => ({
            name: p.periodName || p.periodId,
            dealCount: p.dealCount,
            salesVolumeM: Math.round((p.salesVolume || 0) / 10_000_000),
            ...(showMoney
                ? {
                      commissionM: Math.round((p.commissionTotal || 0) / 10_000_000),
                      paidM: Math.round((p.paidTotal || 0) / 10_000_000),
                      pendingM: Math.round((p.pendingTotal || 0) / 10_000_000),
                  }
                : {}),
        }));
    }, [data, showMoney]);

    const sortedPeople = useMemo(() => {
        const q = personSearch.trim().toLowerCase();
        const rows = (data?.bySalesPerson || []).filter((p) =>
            !q ? true : p.name.toLowerCase().includes(q)
        );
        return [...rows].sort((a, b) => {
            if (sortBy === 'commission' && showMoney) {
                return (b.commissionTotal || 0) - (a.commissionTotal || 0);
            }
            if (sortBy === 'volume') return b.salesVolume - a.salesVolume;
            return b.dealCount - a.dealCount;
        });
    }, [data, personSearch, sortBy, showMoney]);

    const visiblePeriodCols = useMemo(() => {
        return (data?.byPeriod || []).slice(-6);
    }, [data]);

    return (
        <div className="space-y-6" dir="rtl">
            {/* Header & Period Selector */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                            <BarChart3 className="w-5 h-5 text-indigo-600" />
                            گزارش تحلیلی و نمودارهای چنددوره‌ای
                        </h2>
                        <p className="text-xs text-slate-500 mt-1">
                            {showMoney
                                ? 'مشاهده کامل حجم فروش، پاداش و کمیسیون هر کارشناس در بازه‌های مختلف و کل دوره‌ها (سطح مدیر کل)'
                                : accessTier === 'STAFF'
                                    ? 'نمایش عملکرد شخصی شما — مبالغ کمیسیون و پاداش مطابق سیاست محرمانگی فقط برای مدیر کل قابل مشاهده است'
                                    : 'نمایش حجم و وضعیت معاملات کل تیم — مبالغ کمیسیون و پاداش فقط برای مدیر کل قابل مشاهده است'}
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        {showMoney ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <ShieldCheck className="w-3.5 h-3.5" />
                                دسترسی کامل مدیر کل
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                <Lock className="w-3.5 h-3.5" />
                                مبالغ کمیسیون مخفی است
                            </span>
                        )}
                        <button
                            onClick={() => fetchData(selectedPeriodIds)}
                            className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 transition"
                            title="بروزرسانی گزارش"
                        >
                            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                        </button>
                    </div>
                </div>

                {/* Multi-period chips */}
                {(data?.availablePeriods || []).length > 0 && (
                    <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-600 flex items-center gap-1 ml-1">
                            <Calendar className="w-3.5 h-3.5" />
                            فیلتر دوره:
                        </span>
                        <button
                            onClick={selectAllPeriods}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border ${
                                selectedPeriodIds.length === 0
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                        >
                            کل دوره‌ها
                        </button>
                        {(data?.availablePeriods || []).map((p) => {
                            const active = selectedPeriodIds.includes(p.id);
                            return (
                                <button
                                    key={p.id}
                                    onClick={() => togglePeriod(p.id)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border ${
                                        active
                                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                    }`}
                                >
                                    {p.title || p.id}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {error && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl p-4 flex items-center gap-2 text-sm">
                    <AlertCircle className="w-5 h-5 shrink-0" />
                    {error}
                </div>
            )}

            {loading && !data ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
                    در حال تحلیل اطلاعات دوره‌ها...
                </div>
            ) : data ? (
                <>
                    {/* KPI Strip */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                            <div className="text-xs font-bold text-slate-500">تعداد کل معاملات</div>
                            <div className="text-2xl font-black text-slate-900 mt-1">
                                {fmtNum(data.summary.totalDeals)}
                            </div>
                            <div className="text-[11px] text-emerald-600 font-semibold mt-1">
                                {fmtNum(data.summary.paidCount)} نهایی / {fmtNum(data.summary.pendingCount)} در جریان
                            </div>
                        </div>

                        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                            <div className="text-xs font-bold text-slate-500">حجم فروش تجمعی</div>
                            <div className="text-2xl font-black text-indigo-700 mt-1">
                                {fmtTomanShort(data.summary.totalSalesVolume)}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-1">
                                در {fmtNum(data.summary.periodsCount)} دوره مالی
                            </div>
                        </div>

                        {showMoney ? (
                            <>
                                <div className="bg-gradient-to-br from-emerald-50 to-teal-50 rounded-2xl border border-emerald-200 p-4 shadow-sm">
                                    <div className="text-xs font-bold text-emerald-800">مجموع کمیسیون و پاداش</div>
                                    <div className="text-2xl font-black text-emerald-700 mt-1">
                                        {fmtTomanShort(data.summary.totalCommission)}
                                    </div>
                                    <div className="text-[11px] text-emerald-700 mt-1">
                                        میانگین هر معامله: {fmtTomanShort(data.summary.avgCommissionPerDeal)}
                                    </div>
                                </div>
                                <div className="bg-gradient-to-br from-amber-50 to-orange-50 rounded-2xl border border-amber-200 p-4 shadow-sm">
                                    <div className="text-xs font-bold text-amber-800">ذخیره Clawback و نسبت پرداخت</div>
                                    <div className="text-2xl font-black text-amber-700 mt-1">
                                        {data.summary.effectivePayoutRatioPct ?? 0}%
                                    </div>
                                    <div className="text-[11px] text-amber-800 mt-1">
                                        ذخیره احتیاطی: {fmtTomanShort(data.summary.totalClawbackReserve)}
                                    </div>
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                                    <div className="text-xs font-bold text-slate-500">تعداد معاملات تسویه‌شده</div>
                                    <div className="text-2xl font-black text-emerald-600 mt-1">
                                        {fmtNum(data.summary.paidCount)}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-1">
                                        {data.summary.totalDeals > 0
                                            ? `${Math.round((data.summary.paidCount / data.summary.totalDeals) * 100)}% کل معاملات`
                                            : '—'}
                                    </div>
                                </div>
                                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                                    <div className="text-xs font-bold text-slate-500">معاملات در حال پیگیری</div>
                                    <div className="text-2xl font-black text-amber-600 mt-1">
                                        {fmtNum(data.summary.pendingCount)}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-1">
                                        لغوشده: {fmtNum(data.summary.cancelledCount)}
                                    </div>
                                </div>
                            </>
                        )}
                    </div>

                    {/* Charts Grid */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                                    <TrendingUp className="w-4 h-4 text-indigo-600" />
                                    {showMoney
                                        ? 'روند کمیسیون و پاداش دوره‌ای (میلیون تومان)'
                                        : 'روند تعداد و حجم فروش دوره‌ای'}
                                </h3>
                            </div>
                            <div className="h-72 w-full" dir="ltr">
                                <ResponsiveContainer width="100%" height="100%">
                                    {showMoney ? (
                                        <AreaChart data={periodChartData}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                            <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                                            <YAxis tick={{ fontSize: 11 }} />
                                            <Tooltip />
                                            <Legend />
                                            <Area
                                                type="monotone"
                                                dataKey="commissionM"
                                                name="کل کمیسیون (م.ت)"
                                                stroke="#10b981"
                                                fill="#10b981"
                                                fillOpacity={0.2}
                                                strokeWidth={2.5}
                                            />
                                            <Area
                                                type="monotone"
                                                dataKey="paidM"
                                                name="پرداخت‌شده (م.ت)"
                                                stroke="#0ea5e9"
                                                fill="#0ea5e9"
                                                fillOpacity={0.15}
                                                strokeWidth={2}
                                            />
                                        </AreaChart>
                                    ) : (
                                        <BarChart data={periodChartData}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                            <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                                            <YAxis tick={{ fontSize: 11 }} />
                                            <Tooltip />
                                            <Legend />
                                            <Bar
                                                dataKey="dealCount"
                                                name="تعداد معامله"
                                                fill="#6366f1"
                                                radius={[6, 6, 0, 0]}
                                            />
                                        </BarChart>
                                    )}
                                </ResponsiveContainer>
                            </div>
                        </div>

                        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                            <h3 className="text-sm font-extrabold text-slate-800 mb-4 flex items-center gap-2">
                                <Award className="w-4 h-4 text-amber-500" />
                                سهم دسته‌بندی معاملات
                            </h3>
                            <div className="h-72 w-full" dir="ltr">
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie
                                            data={data.byCategory}
                                            dataKey="dealCount"
                                            nameKey="label"
                                            cx="50%"
                                            cy="48%"
                                            innerRadius={52}
                                            outerRadius={82}
                                            paddingAngle={3}
                                        >
                                            {data.byCategory.map((_, i) => (
                                                <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                                            ))}
                                        </Pie>
                                        <Tooltip />
                                        <Legend />
                                    </PieChart>
                                </ResponsiveContainer>
                            </div>
                        </div>
                    </div>

                    {/* Salesperson Cross-Period Breakdown Table */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                            <div>
                                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                                    <Users className="w-4 h-4 text-indigo-600" />
                                    جدول تجمیعی عملکرد کارشناسان به تفکیک دوره
                                </h3>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                    {showMoney
                                        ? 'نمایش سهم واقعی هر کارشناس (با لحاظ Split Credit معاملات اشتراکی) در هر دوره'
                                        : 'مرتب‌سازی بر اساس تعداد و حجم فروش — ارقام کمیسیون مخفی هستند'}
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                <input
                                    type="text"
                                    value={personSearch}
                                    onChange={(e) => setPersonSearch(e.target.value)}
                                    placeholder="جستجوی نام کارشناس..."
                                    className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                                <button
                                    onClick={() =>
                                        setSortBy((prev) =>
                                            prev === 'deals'
                                                ? 'volume'
                                                : prev === 'volume' && showMoney
                                                    ? 'commission'
                                                    : 'deals'
                                        )
                                    }
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 hover:bg-slate-100"
                                >
                                    <ArrowUpDown className="w-3.5 h-3.5" />
                                    {sortBy === 'commission' ? 'مرتب: پاداش' : sortBy === 'volume' ? 'مرتب: حجم فروش' : 'مرتب: تعداد'}
                                </button>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-xs text-right">
                                <thead>
                                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                        <th className="py-2.5 px-3 font-bold">#</th>
                                        <th className="py-2.5 px-3 font-bold">کارشناس فروش</th>
                                        <th className="py-2.5 px-3 font-bold">سهم معاملات</th>
                                        <th className="py-2.5 px-3 font-bold">حجم فروش</th>
                                        {showMoney && (
                                            <>
                                                <th className="py-2.5 px-3 font-bold text-emerald-700">مجموع پاداش</th>
                                                <th className="py-2.5 px-3 font-bold text-sky-700">پرداخت‌شده</th>
                                            </>
                                        )}
                                        {visiblePeriodCols.map((p) => (
                                            <th key={p.periodId} className="py-2.5 px-3 font-bold text-slate-500 whitespace-nowrap">
                                                {p.periodName || p.periodId}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {sortedPeople.length === 0 ? (
                                        <tr>
                                            <td
                                                colSpan={6 + visiblePeriodCols.length}
                                                className="py-8 text-center text-slate-400"
                                            >
                                                رکوردی برای نمایش یافت نشد.
                                            </td>
                                        </tr>
                                    ) : (
                                        sortedPeople.map((person, idx) => (
                                            <tr key={person.name} className="hover:bg-slate-50/70 transition">
                                                <td className="py-2.5 px-3 font-bold text-slate-400">{idx + 1}</td>
                                                <td className="py-2.5 px-3 font-extrabold text-slate-800 whitespace-nowrap">
                                                    {person.name}
                                                </td>
                                                <td className="py-2.5 px-3 font-bold text-slate-700">
                                                    {person.dealCount}
                                                </td>
                                                <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                                                    {fmtTomanShort(person.salesVolume)}
                                                </td>
                                                {showMoney && (
                                                    <>
                                                        <td className="py-2.5 px-3 font-black text-emerald-700 whitespace-nowrap">
                                                            {fmtTomanShort(person.commissionTotal)}
                                                        </td>
                                                        <td className="py-2.5 px-3 font-bold text-sky-700 whitespace-nowrap">
                                                            {fmtTomanShort(person.paidCommission)}
                                                        </td>
                                                    </>
                                                )}
                                                {visiblePeriodCols.map((p) => {
                                                    const cell = person.byPeriod?.[p.periodId];
                                                    if (!cell) {
                                                        return (
                                                            <td key={p.periodId} className="py-2.5 px-3 text-slate-300">
                                                                —
                                                            </td>
                                                        );
                                                    }
                                                    return (
                                                        <td key={p.periodId} className="py-2.5 px-3 whitespace-nowrap">
                                                            {showMoney ? (
                                                                <div>
                                                                    <div className="font-bold text-emerald-700">
                                                                        {fmtTomanShort(cell.commission)}
                                                                    </div>
                                                                    <div className="text-[10px] text-slate-400">
                                                                        {Number(cell.count.toFixed(1))} معامله
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <span className="font-semibold text-slate-700">
                                                                    {Number(cell.count.toFixed(1))} معامله
                                                                </span>
                                                            )}
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </>
            ) : null}
        </div>
    );
};

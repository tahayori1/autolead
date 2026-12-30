import React, { useEffect, useState } from 'react';
import {
    ResponsiveContainer,
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
} from 'recharts';
import {
    Award,
    CheckCircle2,
    Clock,
    Lock,
    RefreshCw,
    UserCheck,
    Link2,
    AlertCircle,
    FileText,
} from 'lucide-react';
import { getMyScorecard, MyScorecardResponse } from '../../services/commissionServerClient';

const fmtNum = (n?: number) => new Intl.NumberFormat('fa-IR').format(Math.round(Number(n || 0)));
const fmtTomanShort = (rial?: number) => {
    const toman = Math.round(Number(rial || 0) / 10);
    if (toman >= 1_000_000_000) return `${(toman / 1_000_000_000).toFixed(2)} م.ت`;
    if (toman >= 1_000_000) return `${(toman / 1_000_000).toFixed(1)} م`;
    return `${fmtNum(toman)} ت`;
};

export const CommissionMyScorecard: React.FC = () => {
    const [data, setData] = useState<MyScorecardResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const load = async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await getMyScorecard();
            setData(res);
        } catch (err: any) {
            setError(err?.message || 'خطا در دریافت کارنامه شخصی');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        load();
    }, []);

    if (loading) {
        return (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
                در حال آماده‌سازی کارنامه شخصی شما...
            </div>
        );
    }

    if (error || !data) {
        return (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl p-4 flex items-center gap-2 text-sm">
                <AlertCircle className="w-5 h-5" />
                {error || 'امکان بارگذاری کارنامه وجود ندارد.'}
            </div>
        );
    }

    const chartData = data.byPeriod.map((p) => ({
        name: p.periodName || p.periodId,
        deals: p.deals,
        ...(data.canViewAmounts ? { commM: Math.round(Number(p.commission || 0) / 10_000_000) } : {}),
    }));

    const completionRate =
        data.summary.totalDeals > 0
            ? Math.round((data.summary.paidDeals / data.summary.totalDeals) * 100)
            : 0;

    return (
        <div className="space-y-6" dir="rtl">
            {/* Personal Identity Card */}
            <div className="bg-gradient-to-l from-indigo-900 via-slate-900 to-slate-800 text-white rounded-2xl p-6 shadow-md">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-2xl bg-white/15 backdrop-blur flex items-center justify-center border border-white/20">
                            <UserCheck className="w-7 h-7 text-emerald-300" />
                        </div>
                        <div>
                            <h2 className="text-xl font-black">
                                کارنامه عملکرد {data.user.fullName || data.user.username}
                            </h2>
                            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-200">
                                <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15">
                                    نقش: {data.user.roleTitle || 'کارشناس'}
                                </span>
                                {data.user.linkedNames.length > 0 ? (
                                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 inline-flex items-center gap-1">
                                        <Link2 className="w-3 h-3" />
                                        نام‌های متصل: {data.user.linkedNames.join('، ')}
                                    </span>
                                ) : (
                                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30">
                                        در صورت عدم نمایش معاملات، از مدیر کل درخواست اتصال نام خود را کنید
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        {!data.canViewAmounts && (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 text-amber-200 text-xs font-bold border border-white/15">
                                <Lock className="w-3.5 h-3.5" />
                                مبالغ کمیسیون محرمانه است
                            </span>
                        )}
                        <button
                            onClick={load}
                            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
                            title="بروزرسانی"
                        >
                            <RefreshCw className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                    <div className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
                        <Award className="w-4 h-4 text-indigo-600" />
                        کل معاملات من
                    </div>
                    <div className="text-2xl font-black text-slate-900 mt-2">{fmtNum(data.summary.totalDeals)}</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                    <div className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        نهایی و تسویه‌شده
                    </div>
                    <div className="text-2xl font-black text-emerald-600 mt-2">{fmtNum(data.summary.paidDeals)}</div>
                    <div className="text-[11px] text-slate-400 mt-1">نرخ تکمیل: {completionRate}%</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                    <div className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-amber-600" />
                        در جریان بررسی
                    </div>
                    <div className="text-2xl font-black text-amber-600 mt-2">{fmtNum(data.summary.pendingDeals)}</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                    <div className="text-xs font-bold text-slate-500">
                        {data.canViewAmounts ? 'کل کمیسیون من (مدیر کل)' : 'حجم کل فروش من'}
                    </div>
                    <div className="text-2xl font-black text-indigo-700 mt-2">
                        {data.canViewAmounts
                            ? fmtTomanShort(data.summary.totalCommission)
                            : fmtTomanShort(data.summary.totalSalesVolume)}
                    </div>
                </div>
            </div>

            {/* Period Trend Chart & Category Summary */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                    <h3 className="text-sm font-extrabold text-slate-800 mb-4">روند عملکرد من در دوره‌های مختلف</h3>
                    <div className="h-64 w-full" dir="ltr">
                        {chartData.length === 0 ? (
                            <div className="h-full flex items-center justify-center text-slate-400 text-xs">
                                هنوز معامله‌ای برای شما ثبت نشده است.
                            </div>
                        ) : (
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={chartData}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                                    <YAxis tick={{ fontSize: 11 }} />
                                    <Tooltip />
                                    <Bar dataKey="deals" name="تعداد معامله" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        )}
                    </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                    <h3 className="text-sm font-extrabold text-slate-800 mb-4">تفکیک نوع معاملات من</h3>
                    <div className="space-y-3">
                        {data.byCategory.length === 0 ? (
                            <div className="text-xs text-slate-400 text-center py-8">داده‌ای ثبت نشده است</div>
                        ) : (
                            data.byCategory.map((c) => {
                                const pct =
                                    data.summary.totalDeals > 0
                                        ? Math.round((c.deals / data.summary.totalDeals) * 100)
                                        : 0;
                                return (
                                    <div key={c.category}>
                                        <div className="flex items-center justify-between text-xs mb-1">
                                            <span className="font-bold text-slate-700">{c.label}</span>
                                            <span className="text-slate-500">
                                                {fmtNum(c.deals)} معامله ({pct}%)
                                            </span>
                                        </div>
                                        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                                            <div
                                                className="h-full bg-indigo-500 rounded-full transition-all"
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
            </div>

            {/* Recent Deals Table */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h3 className="text-sm font-extrabold text-slate-800 mb-4 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-indigo-600" />
                    آخرین معاملات ثبت‌شده به نام شما
                </h3>
                <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right">
                        <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                <th className="py-2.5 px-3 font-bold">خودرو</th>
                                <th className="py-2.5 px-3 font-bold">مشتری</th>
                                <th className="py-2.5 px-3 font-bold">دوره</th>
                                <th className="py-2.5 px-3 font-bold">تاریخ</th>
                                <th className="py-2.5 px-3 font-bold">وضعیت</th>
                                <th className="py-2.5 px-3 font-bold">کد سفارش</th>
                                {data.canViewAmounts && <th className="py-2.5 px-3 font-bold text-emerald-700">مبلغ کمیسیون</th>}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {data.recentDeals.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={data.canViewAmounts ? 7 : 6}
                                        className="py-8 text-center text-slate-400"
                                    >
                                        معامله‌ای برای نمایش در کارنامه یافت نشد.
                                    </td>
                                </tr>
                            ) : (
                                data.recentDeals.map((d, i) => (
                                    <tr key={d.id || i} className="hover:bg-slate-50">
                                        <td className="py-2.5 px-3 font-bold text-slate-800">{d.carModel || '—'}</td>
                                        <td className="py-2.5 px-3 text-slate-600">{d.customerName || d.buyerName || '—'}</td>
                                        <td className="py-2.5 px-3 text-slate-600">{d.periodName || d.periodId || '—'}</td>
                                        <td className="py-2.5 px-3 text-slate-500">{d.saleDate || '—'}</td>
                                        <td className="py-2.5 px-3">
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                    String(d.paymentStatus || '').includes('پرداخت') || d.paymentStatus === 'PAID'
                                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                                                }`}
                                            >
                                                {d.paymentStatus || 'در حال بررسی'}
                                            </span>
                                        </td>
                                        <td className="py-2.5 px-3 font-mono text-[11px] text-indigo-600">
                                            {d.orderTrackingCode || '—'}
                                        </td>
                                        {data.canViewAmounts && (
                                            <td className="py-2.5 px-3 font-bold text-emerald-700">
                                                {fmtTomanShort(d.commissionAmount)}
                                            </td>
                                        )}
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

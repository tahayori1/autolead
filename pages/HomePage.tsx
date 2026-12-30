import React, { useState, useEffect, useMemo } from 'react';
import { 
    LayoutGrid, TrendingUp, 
    Users, Megaphone, Calendar, ArrowLeft, Landmark, FileText,
    Car, Clock, ShieldCheck, Sparkles, Layers, CheckCircle2, Search, Filter, AlertCircle, Package
} from 'lucide-react';
import type { ActiveView } from '../App';
import { getConditions, getAnnouncements } from '../services/api';
import type { CarSaleCondition, Announcement } from '../types';
import AnnouncementViewModal from '../components/AnnouncementViewModal';
import RichDescription from '../components/RichDescription';
import { canViewPartnerNotes, canViewSalesOwnerInfo } from '../utils/conditionAccess';
import { stripDescriptionToPlainText } from '../utils/conditionDescription';

interface HomePageProps {
    onNavigate: (view: ActiveView) => void;
    loggedInUser?: any;
}

const HomePage: React.FC<HomePageProps> = ({ onNavigate, loggedInUser }) => {
    const [conditions, setConditions] = useState<CarSaleCondition[]>([]);
    const [announcements, setAnnouncements] = useState<Announcement[]>([]);
    const [loading, setLoading] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [viewingAnnouncement, setViewingAnnouncement] = useState<Announcement | null>(null);
    const [expandedConditionId, setExpandedConditionId] = useState<number | null>(null);
    const canSeeOwnerInfo = canViewSalesOwnerInfo(loggedInUser);
    const canSeePartnerNotes = canViewPartnerNotes(loggedInUser);

    const parseConditionPriceToman = (raw?: number | string | null): number => {
        if (raw === null || raw === undefined || raw === '') return 0;
        const cleaned = String(raw)
            .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
            .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
            .replace(/[^\d.]/g, '');
        const num = Number(cleaned);
        if (!Number.isFinite(num) || num <= 0) return 0;
        // conditions.initial_deposit is already in Toman (e.g. 3.6B - 30B Toman)
        return num >= 150_000_000_000 ? Math.round(num / 10) : Math.round(num);
    };

    const getConditionUpdatedMs = (c: CarSaleCondition): number => {
        const anyC = c as any;
        const raw = anyC.updated_at || anyC.updatedAt || anyC.created_at || anyC.createdAt;
        if (!raw) return 0;
        const ms = new Date(raw).getTime();
        return Number.isFinite(ms) ? ms : 0;
    };

    const formatFaDateTime = (ms: number): string => {
        if (!ms) return '—';
        try {
            return new Date(ms).toLocaleString('fa-IR', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
            });
        } catch {
            return '—';
        }
    };

    const latestConditionUpdateMs = useMemo(() => {
        let latest = 0;
        for (const c of conditions) {
            const ms = getConditionUpdatedMs(c);
            if (ms > latest) latest = ms;
        }
        return latest;
    }, [conditions]);

    const loadData = () => {
        setLoading(true);
        setFetchError(null);
        Promise.all([
            getConditions().catch(() => [] as CarSaleCondition[]),
            getAnnouncements().catch(() => [] as Announcement[])
        ])
            .then(([condData, annData]) => {
                setConditions(Array.isArray(condData) ? condData : []);
                setAnnouncements(Array.isArray(annData) ? annData : []);
            })
            .catch(err => {
                console.warn("Could not load homepage inventory/announcements:", err);
                setFetchError('دریافت اطلاعات موجودی از سرور با خطا مواجه شد.');
            })
            .finally(() => setLoading(false));
    };

    useEffect(() => {
        loadData();
    }, []);

    const persianDate = useMemo(() => {
        try {
            return new Intl.DateTimeFormat('fa-IR', {
                dateStyle: 'full'
            }).format(new Date());
        } catch {
            return new Date().toLocaleDateString('fa-IR');
        }
    }, []);

    const filteredConditions = useMemo(() => {
        return conditions.filter(c => {
            const matchesQuery = !searchQuery.trim() || 
                String(c.car_model || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                String(c.colors || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                stripDescriptionToPlainText(c.descriptions).toLowerCase().includes(searchQuery.toLowerCase());
            
            const matchesStatus = statusFilter === 'all' || 
                (statusFilter === 'available' && (c.status === 'موجود' || c.stock_quantity > 0)) ||
                (statusFilter === 'sold' && c.status === 'فروخته شد') ||
                (statusFilter === 'full' && c.status === 'تکمیل ظرفیت');

            return matchesQuery && matchesStatus;
        });
    }, [conditions, searchQuery, statusFilter]);

    const userName = loggedInUser?.full_name || loggedInUser?.username || 'همکار گرامی';

    const quickLinks = [
        { id: 'inventory' as ActiveView, label: 'موجودی انبار', desc: 'لیست کامل و فیلترها', icon: Car, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200/60 dark:border-emerald-800/40' },
        { id: 'users' as ActiveView, label: 'مدیریت مشتریان (CRM)', desc: 'پیگیری و ثبت سرنخ‌ها', icon: Users, color: 'text-sky-600 dark:text-sky-400', bg: 'bg-sky-50 dark:bg-sky-950/40 border-sky-200/60 dark:border-sky-800/40' },
        { id: 'car-prices' as ActiveView, label: 'قیمت روز خودرو', desc: 'استعلام لحظه‌ای و آمار', icon: TrendingUp, color: 'text-rose-600 dark:text-rose-400', bg: 'bg-rose-50 dark:bg-rose-950/40 border-rose-200/60 dark:border-rose-800/40' },
        { id: 'conditions' as ActiveView, label: 'بخشنامه‌های فروش', desc: 'شرایط اقساطی و نقدی', icon: FileText, color: 'text-indigo-600 dark:text-indigo-400', bg: 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200/60 dark:border-indigo-800/40' },
        { id: 'bank-letter' as ActiveView, label: 'قرارداد صلح و بانک', desc: 'صدور نامه‌ها و قرارداد', icon: Landmark, color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200/60 dark:border-amber-800/40' },
        { id: 'announcements' as ActiveView, label: 'تابلو اعلانات', desc: 'اخبار و ابلاغیه‌ها', icon: Megaphone, color: 'text-purple-600 dark:text-purple-400', bg: 'bg-purple-50 dark:bg-purple-950/40 border-purple-200/60 dark:border-purple-800/40' },
    ];

    const getStatusBadge = (status: string, stock: number) => {
        if (status === 'موجود' || stock > 0) {
            return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">موجود ({stock || 1})</span>;
        }
        if (status === 'تکمیل ظرفیت') {
            return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">تکمیل ظرفیت</span>;
        }
        return <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">{status || 'نامشخص'}</span>;
    };

    return (
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8 animate-fade-in max-w-7xl" dir="rtl">
            {/* Hero Welcome Banner */}
            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 sm:p-8 shadow-xl border border-indigo-900/40 relative overflow-hidden text-white">
                <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 pointer-events-none"></div>
                <div className="absolute bottom-0 left-0 w-64 h-64 bg-sky-500/10 rounded-full blur-2xl translate-y-1/3 -translate-x-1/4 pointer-events-none"></div>

                <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                    <div className="space-y-2">
                        <div className="flex items-center gap-2.5">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                                <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                                <span>سامانه یکپارچه آتولید</span>
                            </span>
                            <span className="text-xs text-slate-300/80 hidden sm:inline-flex items-center gap-1">
                                <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                                {persianDate}
                            </span>
                        </div>
                        <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                            خوش آمدید، {userName}
                        </h1>
                        <p className="text-slate-300 text-xs sm:text-sm font-medium max-w-2xl leading-relaxed">
                            پیشخوان جامع مدیریت موجودی خودروها، شرایط فروش، قیمت‌های لحظه‌ای و پیگیری سرنخ‌های مشتریان.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 sm:self-center">
                        <div className="flex items-center gap-2 bg-white/10 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-white/10 text-xs">
                            <ShieldCheck className="w-4 h-4 text-emerald-400" />
                            <span className="font-bold">ارتباط با دیتابیس فعال</span>
                        </div>
                        <div className="flex items-center gap-2 bg-white/10 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-white/10 text-xs">
                            <Package className="w-4 h-4 text-sky-400" />
                            <span className="font-bold">{conditions.length} رکورد موجودی</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Quick Navigation Section (دسترسی سریع) */}
            <section className="space-y-4">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-2xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shadow-sm">
                            <LayoutGrid className="w-4.5 h-4.5" />
                        </div>
                        <div>
                            <h2 className="text-lg font-black text-slate-800 dark:text-white">
                                دسترسی سریع به بخش‌های اصلی
                            </h2>
                            <p className="text-xs text-slate-400">میانبرهای پرکاربرد برای تسریع امور روزانه</p>
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5 sm:gap-4">
                    {quickLinks.map((item) => (
                        <button 
                            key={item.id}
                            onClick={() => onNavigate(item.id)}
                            className="bg-white dark:bg-slate-850 p-4 sm:p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-indigo-500/60 dark:hover:border-indigo-500/60 transition-all hover:shadow-lg group text-right flex flex-col justify-between gap-3 active:scale-95 relative overflow-hidden"
                        >
                            <div className="flex items-center justify-between w-full">
                                <div className={`p-3 rounded-xl ${item.bg} ${item.color} border transition-transform group-hover:scale-110 shadow-sm`}>
                                    <item.icon className="w-5 h-5" />
                                </div>
                                <ArrowLeft className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-indigo-500 dark:group-hover:text-indigo-400 group-hover:-translate-x-1 transition-all" />
                            </div>
                            <div className="space-y-1">
                                <span className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100 block line-clamp-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                                    {item.label}
                                </span>
                                <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 block line-clamp-1">
                                    {item.desc}
                                </span>
                            </div>
                        </button>
                    ))}
                </div>
            </section>

            {/* Inventory List Section (لیست موجودی خودروها - AutoLead) */}
            <section className="space-y-4">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-sm">
                            <Car className="w-4.5 h-4.5" />
                        </div>
                        <div>
                            <h2 className="text-lg font-black text-slate-800 dark:text-white">
                                لیست موجودی خودروها و بخشنامه فروش (AutoLead)
                            </h2>
                            <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-500">
                                <span>قیمت اعلامی مطابق با بخشنامه (تومان)</span>
                                {latestConditionUpdateMs > 0 && (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-bold">
                                        <Clock className="w-3.5 h-3.5" />
                                        آخرین بروزرسانی بخشنامه: {formatFaDateTime(latestConditionUpdateMs)}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="جستجوی مدل خودرو، رنگ..."
                                className="w-full sm:w-60 pr-9 pl-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                        </div>

                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                        >
                            <option value="all">همه وضعیت‌ها</option>
                            <option value="available">موجود در انبار</option>
                            <option value="full">تکمیل ظرفیت</option>
                            <option value="sold">فروخته شده</option>
                        </select>

                        <button
                            type="button"
                            onClick={() => onNavigate('inventory')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-xs"
                        >
                            <span>مدیریت کامل انبار</span>
                            <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>

                <div className="bg-white dark:bg-slate-850 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
                    {loading ? (
                        <div className="py-24 flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
                            <div className="w-8 h-8 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin"></div>
                            <span>در حال بارگذاری لیست موجودی خودروها از آتولید...</span>
                        </div>
                    ) : fetchError ? (
                        <div className="py-16 text-center text-slate-500 dark:text-slate-400 text-xs space-y-3">
                            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
                            <p>{fetchError}</p>
                            <button
                                type="button"
                                onClick={loadData}
                                className="px-4 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-600 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-800 transition-colors"
                            >
                                تلاش مجدد
                            </button>
                        </div>
                    ) : filteredConditions.length === 0 ? (
                        <div className="py-20 text-center text-slate-400 text-xs space-y-2">
                            <Car className="w-8 h-8 text-slate-300 mx-auto" />
                            <p>هیچ خودرو یا شرط فروشی مطابق با جستجوی شما یافت نشد.</p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-right text-xs">
                                <thead className="bg-slate-50 dark:bg-slate-900/80 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                    <tr>
                                        <th className="p-4 font-bold">مدل خودرو</th>
                                        <th className="p-4 font-bold">سال</th>
                                        <th className="p-4 font-bold">نوع فروش / پرداخت</th>
                                        <th className="p-4 font-bold">قیمت / پیش‌پرداخت بخشنامه (تومان)</th>
                                        <th className="p-4 font-bold">رنگ‌های موجود</th>
                                        <th className="p-4 font-bold">تحویل</th>
                                        <th className="p-4 font-bold">وضعیت</th>
                                        <th className="p-4 font-bold">آخرین بروزرسانی</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {filteredConditions.map((cond) => {
                                        const priceToman = parseConditionPriceToman(cond.initial_deposit);
                                        const isLeasing = /لیزینگ|اقساط|قسطی|پیش/.test(`${cond.sale_type || ''} ${cond.pay_type || ''}`);
                                        const updatedMs = getConditionUpdatedMs(cond);
                                        const isExpanded = expandedConditionId === cond.id;
                                        const hasExpandable = Boolean(
                                            cond.descriptions ||
                                            (canSeePartnerNotes && cond.partner_notes) ||
                                            (canSeeOwnerInfo && (cond.owner_name || cond.contract_status || cond.attorney_status || cond.owner_notes))
                                        );
                                        return (
                                            <React.Fragment key={cond.id}>
                                                <tr
                                                    onClick={() => hasExpandable ? setExpandedConditionId(isExpanded ? null : cond.id) : undefined}
                                                    className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors ${hasExpandable ? 'cursor-pointer' : ''}`}
                                                >
                                                    <td className="p-4 font-black text-slate-800 dark:text-white">
                                                        <div>{cond.car_model || '—'}</div>
                                                        <div className="flex flex-wrap gap-1 mt-1 font-normal">
                                                            {canSeeOwnerInfo && cond.owner_name && (
                                                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 font-bold">
                                                                    مالک: {cond.owner_name}
                                                                </span>
                                                            )}
                                                            {canSeeOwnerInfo && cond.contract_status && (
                                                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200 font-bold">
                                                                    قولنامه: {cond.contract_status}
                                                                </span>
                                                            )}
                                                            {canSeeOwnerInfo && cond.attorney_status && (
                                                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200 font-bold">
                                                                    وکالت: {cond.attorney_status}
                                                                </span>
                                                            )}
                                                            {canSeePartnerNotes && cond.partner_notes && (
                                                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold">
                                                                    ویژه همکار
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="p-4 font-mono text-slate-600 dark:text-slate-300">
                                                        {cond.model || '—'}
                                                    </td>
                                                    <td className="p-4 text-slate-700 dark:text-slate-300">
                                                        <div className="font-bold">{cond.sale_type || 'نقدی'}</div>
                                                        <div className="text-[11px] text-slate-400">{cond.pay_type || '—'}</div>
                                                    </td>
                                                    <td className="p-4 whitespace-nowrap">
                                                        <div className="font-black text-emerald-700 dark:text-emerald-400">
                                                            {priceToman > 0 ? `${priceToman.toLocaleString('fa-IR')} تومان` : 'طبق بخشنامه / تماس'}
                                                        </div>
                                                        <div className="text-[10px] text-slate-400">
                                                            {isLeasing ? 'پیش‌پرداخت بخشنامه' : 'قیمت اعلامی بخشنامه'}
                                                        </div>
                                                    </td>
                                                    <td className="p-4 text-slate-600 dark:text-slate-300">
                                                        {Array.isArray(cond.colors) ? cond.colors.join('، ') : cond.colors || '—'}
                                                    </td>
                                                    <td className="p-4 text-slate-600 dark:text-slate-300">
                                                        {cond.delivery_time || 'فوری'}
                                                    </td>
                                                    <td className="p-4">
                                                        {getStatusBadge(cond.status, cond.stock_quantity)}
                                                    </td>
                                                    <td className="p-4 text-[11px] text-slate-400 whitespace-nowrap">
                                                        {updatedMs > 0 ? formatFaDateTime(updatedMs) : '—'}
                                                    </td>
                                                </tr>
                                                {isExpanded && hasExpandable && (
                                                    <tr className="bg-slate-50/80 dark:bg-slate-900/60">
                                                        <td colSpan={8} className="p-4 space-y-3">
                                                            {canSeeOwnerInfo && (cond.owner_name || cond.contract_status || cond.attorney_status || cond.owner_notes) && (
                                                                <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200 dark:border-sky-800/50 space-y-1.5">
                                                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                                                                        {cond.owner_name && <span className="font-black text-sky-800 dark:text-sky-300">مالک: {cond.owner_name}</span>}
                                                                        {cond.owner_phone && <span className="font-mono text-slate-700 dark:text-slate-200">{cond.owner_phone}</span>}
                                                                        {cond.contract_status && <span className="font-bold text-slate-700 dark:text-slate-200">قولنامه: {cond.contract_status}</span>}
                                                                        {cond.attorney_status && <span className="font-bold text-slate-700 dark:text-slate-200">وکالتنامه: {cond.attorney_status}</span>}
                                                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 font-bold">فقط پرسنل فروش</span>
                                                                    </div>
                                                                    {cond.owner_notes && <RichDescription content={cond.owner_notes} compact />}
                                                                </div>
                                                            )}
                                                            {cond.descriptions && (
                                                                <div>
                                                                    <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 mb-1">
                                                                        جزئیات بخشنامه ({cond.car_model}):
                                                                    </div>
                                                                    <RichDescription content={cond.descriptions} compact />
                                                                </div>
                                                            )}
                                                            {canSeePartnerNotes && cond.partner_notes && (
                                                                <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/50">
                                                                    <div className="text-[11px] font-black text-amber-800 dark:text-amber-300 mb-1">
                                                                        توضیحات ویژه همکار:
                                                                    </div>
                                                                    <RichDescription content={cond.partner_notes} compact />
                                                                </div>
                                                            )}
                                                        </td>
                                                    </tr>
                                                )}
                                            </React.Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </section>

            {/* Announcement View Modal */}
            <AnnouncementViewModal
                isOpen={Boolean(viewingAnnouncement)}
                onClose={() => setViewingAnnouncement(null)}
                announcement={viewingAnnouncement}
            />
        </div>
    );
};

export default HomePage;

import React, { useMemo, useState } from 'react';
import {
    Radio,
    Plus,
    Edit2,
    Trash2,
    Link2,
    TrendingUp,
    Download,
    Save,
    X,
    CheckCircle2,
    AlertCircle,
    DollarSign,
    Users,
} from 'lucide-react';
import {
    ResponsiveContainer,
    BarChart,
    Bar,
    XAxis,
    YAxis,
    Tooltip,
    CartesianGrid,
} from 'recharts';
import type { AdCampaign, AdChannel, CarOrder, User } from '../../types';
import { analyzeChannelSalesAttribution } from '../../utils/marketingAnalytics';
import { deleteAdChannel, saveAdChannel } from '../../utils/marketingStrategyStore';
import { updateUser } from '../../services/api';

interface ChannelAttributionSectionProps {
    channels: AdChannel[];
    campaigns: AdCampaign[];
    users: User[];
    orders: CarOrder[];
    onDataChanged: () => void;
    onUsersChanged: (updater: (prev: User[]) => User[]) => void;
    showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const PLATFORM_CATEGORY_LABELS: Record<AdChannel['platformCategory'], string> = {
    SOCIAL: 'شبکه اجتماعی',
    CLASSIFIEDS: 'آگهی و نیازمندی',
    WEBSITE: 'وب‌سایت و سئو',
    MESSENGER: 'پیام‌رسان‌ها',
    SMS: 'پیامک انبوه',
    SHOWROOM: 'نمایشگاه و حضوری',
    REFERRAL: 'معرفی مشتریان',
    OTHER: 'سایر',
};

const formatTomanCompact = (val: number) => {
    if (!val) return '۰';
    if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toLocaleString('fa-IR', { maximumFractionDigits: 2 })} میلیارد`;
    if (val >= 1_000_000) return `${(val / 1_000_000).toLocaleString('fa-IR', { maximumFractionDigits: 1 })} میلیون`;
    return val.toLocaleString('fa-IR');
};

export const ChannelAttributionSection: React.FC<ChannelAttributionSectionProps> = ({
    channels,
    campaigns,
    users,
    orders,
    onDataChanged,
    onUsersChanged,
    showToast,
}) => {
    const [activeView, setActiveView] = useState<'attribution' | 'channels' | 'connect'>('attribution');
    const [channelFormOpen, setChannelFormOpen] = useState(false);
    const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
    const [chName, setChName] = useState('');
    const [chCategory, setChCategory] = useState<AdChannel['platformCategory']>('SOCIAL');
    const [chKeywords, setChKeywords] = useState('');
    const [chBudgetMillion, setChBudgetMillion] = useState('');
    const [chCostModel, setChCostModel] = useState<AdChannel['costModel']>('FIXED');
    const [chOwner, setChOwner] = useState('');
    const [chUrl, setChUrl] = useState('');
    const [chActive, setChActive] = useState(true);
    const [chNotes, setChNotes] = useState('');

    // Lead-to-channel mapping state
    const [keywordTargetMap, setKeywordTargetMap] = useState<Record<string, string>>({});
    const [leadAssigningId, setLeadAssigningId] = useState<number | null>(null);
    const [leadSearch, setLeadSearch] = useState('');

    const report = useMemo(
        () => analyzeChannelSalesAttribution(users, orders, campaigns, channels),
        [users, orders, campaigns, channels]
    );

    const chartData = useMemo(
        () =>
            report.rows
                .filter((r) => r.totalLeads > 0 || r.effectiveSalesUnits > 0)
                .slice(0, 8)
                .map((r) => ({
                    name: r.channelName,
                    سرنخ: r.totalLeads,
                    فروش: r.effectiveSalesUnits,
                })),
        [report.rows]
    );

    const filteredUnattributedUsers = useMemo(() => {
        const q = leadSearch.trim().toLowerCase();
        const list = report.unattributedUsers;
        if (!q) return list.slice(0, 40);
        return list
            .filter(
                (u) =>
                    (u.FullName || '').toLowerCase().includes(q) ||
                    (u.Number || '').includes(q) ||
                    (u.CarModel || '').toLowerCase().includes(q) ||
                    (u.reference || '').toLowerCase().includes(q)
            )
            .slice(0, 40);
    }, [report.unattributedUsers, leadSearch]);

    const resetChannelForm = () => {
        setEditingChannelId(null);
        setChannelFormOpen(false);
        setChName('');
        setChCategory('SOCIAL');
        setChKeywords('');
        setChBudgetMillion('');
        setChCostModel('FIXED');
        setChOwner('');
        setChUrl('');
        setChActive(true);
        setChNotes('');
    };

    const handleSaveChannel = (e: React.FormEvent) => {
        e.preventDefault();
        if (!chName.trim()) {
            showToast('لطفاً نام کانال تبلیغاتی را وارد کنید.', 'error');
            return;
        }
        const now = new Date().toISOString();
        const existing = editingChannelId ? channels.find((c) => c.id === editingChannelId) : null;
        const parsedKeywords = chKeywords
            .split(/[،,]/)
            .map((s) => s.trim())
            .filter(Boolean);
        if (!parsedKeywords.includes(chName.trim())) {
            parsedKeywords.unshift(chName.trim());
        }
        const payload: AdChannel = {
            id: editingChannelId || `ch_${Date.now()}`,
            name: chName.trim(),
            platformCategory: chCategory,
            sourceKeywords: Array.from(new Set(parsedKeywords)),
            monthlyBudget: Math.max(0, Number(chBudgetMillion) || 0) * 1_000_000,
            costModel: chCostModel,
            ownerName: chOwner.trim() || undefined,
            handleOrUrl: chUrl.trim() || undefined,
            isActive: chActive,
            notes: chNotes.trim() || undefined,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
        };
        saveAdChannel(payload);
        onDataChanged();
        resetChannelForm();
        showToast('کانال تبلیغاتی ذخیره شد.', 'success');
    };

    const openEditChannel = (ch: AdChannel) => {
        setEditingChannelId(ch.id);
        setChName(ch.name);
        setChCategory(ch.platformCategory);
        setChKeywords((ch.sourceKeywords || []).join('، '));
        setChBudgetMillion(ch.monthlyBudget ? String(Math.round(ch.monthlyBudget / 1_000_000)) : '');
        setChCostModel(ch.costModel);
        setChOwner(ch.ownerName || '');
        setChUrl(ch.handleOrUrl || '');
        setChActive(ch.isActive);
        setChNotes(ch.notes || '');
        setChannelFormOpen(true);
        setActiveView('channels');
    };

    const handleBindReferenceToChannel = (rawReference: string, targetChannelId: string) => {
        const ch = channels.find((c) => c.id === targetChannelId);
        if (!ch) {
            showToast('لطفاً یک کانال تبلیغاتی انتخاب کنید.', 'error');
            return;
        }
        const nextKeywords = Array.from(new Set([...(ch.sourceKeywords || []), rawReference.trim()]));
        saveAdChannel({ ...ch, sourceKeywords: nextKeywords, updatedAt: new Date().toISOString() });
        onDataChanged();
        showToast(`منبع «${rawReference}» به کانال «${ch.name}» متصل شد.`, 'success');
    };

    const handleAssignLeadToChannel = async (user: User, channelName: string) => {
        if (!channelName) return;
        setLeadAssigningId(user.id);
        try {
            const updated = await updateUser(user.id, { ...user, reference: channelName });
            onUsersChanged((prev) => prev.map((u) => (u.id === user.id ? { ...u, ...updated, reference: channelName } : u)));
            showToast(`سرنخ ${user.FullName || user.Number} به کانال «${channelName}» متصل شد.`, 'success');
        } catch {
            showToast('خطا در اتصال سرنخ به کانال تبلیغاتی.', 'error');
        } finally {
            setLeadAssigningId(null);
        }
    };

    const handleExportAttributionCsv = () => {
        const headers = ['کانال تبلیغاتی', 'تعداد سرنخ', 'سرنخ فعال', 'مشتری خریدار (WON)', 'سفارش ثبت‌شده', 'تحویل تکمیل‌شده', 'فروش موثر', 'درآمد کل (تومان)', 'نرخ تبدیل (٪)', 'هزینه جذب هر سرنخ'];
        const lines = report.rows.map((r) => [
            r.channelName,
            r.totalLeads,
            r.contactedOrActiveLeads,
            r.wonLeads,
            r.matchedOrdersCount,
            r.completedOrdersCount,
            r.effectiveSalesUnits,
            r.totalRevenue,
            r.conversionRatePercent,
            r.costPerLead ?? '',
        ]);
        const csv = '\uFEFF' + [headers, ...lines].map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `channel-sales-attribution.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div className="space-y-6">
            {/* Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-800 p-3 rounded-2xl border border-slate-200 dark:border-slate-700">
                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() => setActiveView('attribution')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                            activeView === 'attribution'
                                ? 'bg-emerald-600 text-white shadow-sm'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        <TrendingUp className="w-4 h-4" />
                        <span>گزارش فروش حاصل از هر کانال</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveView('channels')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                            activeView === 'channels'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        <Radio className="w-4 h-4" />
                        <span>کانال‌های تبلیغاتی ({channels.length.toLocaleString('fa-IR')})</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveView('connect')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                            activeView === 'connect'
                                ? 'bg-amber-600 text-white shadow-sm'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        <Link2 className="w-4 h-4" />
                        <span>
                            اتصال سرنخ‌ها به منبع تبلیغاتی
                            {report.unattributedUsers.length > 0 && ` (${report.unattributedUsers.length.toLocaleString('fa-IR')})`}
                        </span>
                    </button>
                </div>

                <div className="flex items-center gap-2">
                    {activeView === 'attribution' && (
                        <button
                            type="button"
                            onClick={handleExportAttributionCsv}
                            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white flex items-center gap-1.5 cursor-pointer"
                        >
                            <Download className="w-3.5 h-3.5" />
                            <span>خروجی اکسل</span>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => {
                            resetChannelForm();
                            setChannelFormOpen(true);
                            setActiveView('channels');
                        }}
                        className="px-4 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5 cursor-pointer"
                    >
                        <Plus className="w-4 h-4" />
                        <span>ثبت کانال تبلیغاتی</span>
                    </button>
                </div>
            </div>

            {/* 1. Channel-to-Sale Attribution Report */}
            {activeView === 'attribution' && (
                <div className="space-y-5">
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                            <div className="text-xs font-bold text-slate-500 flex items-center justify-between">
                                <span>کل سرنخ‌های CRM</span>
                                <Users className="w-4 h-4 text-sky-600" />
                            </div>
                            <div className="text-2xl font-black text-slate-800 dark:text-white font-mono mt-1.5">
                                {report.totalLeads.toLocaleString('fa-IR')}
                            </div>
                            <div className="text-[11px] text-emerald-600 font-bold mt-1">
                                متصل به کانال: {report.attributedLeads.toLocaleString('fa-IR')} سرنخ
                            </div>
                        </div>
                        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                            <div className="text-xs font-bold text-slate-500 flex items-center justify-between">
                                <span>فروش و سفارش موثر</span>
                                <TrendingUp className="w-4 h-4 text-emerald-600" />
                            </div>
                            <div className="text-2xl font-black text-emerald-600 font-mono mt-1.5">
                                {report.totalEffectiveSales.toLocaleString('fa-IR')}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-1">
                                سفارش ثبت‌شده: {report.totalOrdersCount.toLocaleString('fa-IR')} دستگاه
                            </div>
                        </div>
                        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                            <div className="text-xs font-bold text-slate-500 flex items-center justify-between">
                                <span>ارزش ریالی فروش متصل</span>
                                <DollarSign className="w-4 h-4 text-indigo-600" />
                            </div>
                            <div className="text-xl font-black text-indigo-700 dark:text-indigo-300 font-mono mt-1.5 truncate">
                                {formatTomanCompact(report.totalRevenue)}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-1">تومان (براساس سفارشات فروش)</div>
                        </div>
                        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-amber-200 dark:border-amber-800">
                            <div className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center justify-between">
                                <span>سرنخ‌های بدون منبع متصل</span>
                                <AlertCircle className="w-4 h-4 text-amber-600" />
                            </div>
                            <div className="text-2xl font-black text-amber-700 dark:text-amber-300 font-mono mt-1.5">
                                {report.unattributedLeads.toLocaleString('fa-IR')}
                            </div>
                            <button
                                type="button"
                                onClick={() => setActiveView('connect')}
                                className="text-[11px] font-bold text-amber-700 underline mt-1 cursor-pointer"
                            >
                                اتصال سریع سرنخ‌ها به کانال
                            </button>
                        </div>
                    </div>

                    {chartData.length > 0 && (
                        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700">
                            <h4 className="font-black text-sm text-slate-800 dark:text-white mb-4">
                                مقایسه جذب سرنخ و فروش حاصل از هر کانال تبلیغاتی
                            </h4>
                            <div className="h-64 w-full" dir="ltr">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={chartData}>
                                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                                        <YAxis tick={{ fontSize: 11 }} />
                                        <Tooltip />
                                        <Bar dataKey="سرنخ" fill="#6366f1" radius={[6, 6, 0, 0]} />
                                        <Bar dataKey="فروش" fill="#10b981" radius={[6, 6, 0, 0]} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </div>
                    )}

                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
                        <table className="w-full text-right text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 font-black border-b border-slate-200 dark:border-slate-700">
                                <tr>
                                    <th className="p-3">کانال تبلیغاتی</th>
                                    <th className="p-3">سرنخ (Lead)</th>
                                    <th className="p-3">سهم سرنخ</th>
                                    <th className="p-3">پیگیری‌شده</th>
                                    <th className="p-3">خرید موفق (WON)</th>
                                    <th className="p-3">سفارش فروش</th>
                                    <th className="p-3">درآمد کل (تومان)</th>
                                    <th className="p-3">نرخ تبدیل</th>
                                    <th className="p-3">هزینه هر سرنخ</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                {report.rows.map((row) => (
                                    <tr key={row.channelId} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                                        <td className="p-3 font-black text-slate-800 dark:text-white">
                                            <div className="flex items-center gap-1.5">
                                                <span>{row.channelName}</span>
                                                {row.isConfiguredChannel && (
                                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-3 font-mono font-bold">{row.totalLeads.toLocaleString('fa-IR')}</td>
                                        <td className="p-3 font-mono text-slate-500">{row.leadSharePercent.toLocaleString('fa-IR')}٪</td>
                                        <td className="p-3 font-mono">{row.contactedOrActiveLeads.toLocaleString('fa-IR')}</td>
                                        <td className="p-3 font-mono font-bold text-emerald-600">{row.wonLeads.toLocaleString('fa-IR')}</td>
                                        <td className="p-3 font-mono font-bold text-indigo-600">
                                            {row.matchedOrdersCount.toLocaleString('fa-IR')}
                                            {row.completedOrdersCount > 0 && (
                                                <span className="text-[10px] text-slate-400 mr-1">
                                                    ({row.completedOrdersCount.toLocaleString('fa-IR')} تحویل)
                                                </span>
                                            )}
                                        </td>
                                        <td className="p-3 font-mono font-bold">{formatTomanCompact(row.totalRevenue)}</td>
                                        <td className="p-3 font-mono">
                                            <span className={`px-2 py-0.5 rounded-lg font-bold ${
                                                row.conversionRatePercent >= 15
                                                    ? 'bg-emerald-100 text-emerald-700'
                                                    : row.conversionRatePercent > 0
                                                    ? 'bg-sky-100 text-sky-700'
                                                    : 'bg-slate-100 text-slate-500'
                                            }`}>
                                                {row.conversionRatePercent.toLocaleString('fa-IR')}٪
                                            </span>
                                        </td>
                                        <td className="p-3 font-mono text-slate-500">
                                            {row.costPerLead ? formatTomanCompact(row.costPerLead) : '—'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* 2. Ad Channels Management */}
            {activeView === 'channels' && (
                <div className="space-y-4">
                    {channelFormOpen && (
                        <form onSubmit={handleSaveChannel} className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-indigo-200 dark:border-indigo-800 space-y-4 shadow-sm">
                            <div className="flex items-center justify-between">
                                <h4 className="font-black text-slate-800 dark:text-white text-sm">
                                    {editingChannelId ? 'ویرایش کانال تبلیغاتی' : 'ثبت کانال تبلیغاتی جدید'}
                                </h4>
                                <button type="button" onClick={resetChannelForm} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">نام کانال تبلیغاتی *</label>
                                    <input value={chName} onChange={(e) => setChName(e.target.value)} placeholder="مثلاً اینستاگرام نمایشگاه" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" required />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">دسته‌بندی</label>
                                    <select value={chCategory} onChange={(e) => setChCategory(e.target.value as any)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                                        {Object.entries(PLATFORM_CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">بودجه ماهانه (میلیون تومان)</label>
                                    <input type="number" value={chBudgetMillion} onChange={(e) => setChBudgetMillion(e.target.value)} placeholder="مثلاً 30" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">مدل هزینه</label>
                                    <select value={chCostModel} onChange={(e) => setChCostModel(e.target.value as any)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                                        <option value="FIXED">بودجه ثابت ماهانه</option>
                                        <option value="CPL">هزینه به ازای سرنخ (CPL)</option>
                                        <option value="CPC">هزینه به ازای کلیک (CPC)</option>
                                        <option value="ORGANIC">ارگانیک / رایگان</option>
                                    </select>
                                </div>
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">کلیدواژه‌های اتصال سرنخ (با ویرگول جدا کنید)</label>
                                    <input value={chKeywords} onChange={(e) => setChKeywords(e.target.value)} placeholder="مثلاً اینستاگرام، پیج، ریلز، استوری" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">مسئول کانال</label>
                                    <input value={chOwner} onChange={(e) => setChOwner(e.target.value)} placeholder="نام ادمین / کارشناس" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">آدرس / شناسه صفحه</label>
                                    <input value={chUrl} onChange={(e) => setChUrl(e.target.value)} placeholder="@hoseinikhodro" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" dir="ltr" />
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                                    <input type="checkbox" checked={chActive} onChange={(e) => setChActive(e.target.checked)} />
                                    <span>کانال فعال است</span>
                                </label>
                                <div className="flex gap-2">
                                    <button type="button" onClick={resetChannelForm} className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200">انصراف</button>
                                    <button type="submit" className="px-5 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5">
                                        <Save className="w-4 h-4" />
                                        <span>ذخیره کانال</span>
                                    </button>
                                </div>
                            </div>
                        </form>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {channels.map((ch) => (
                            <div key={ch.id} className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2.5 shadow-xs">
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                            {PLATFORM_CATEGORY_LABELS[ch.platformCategory]}
                                        </span>
                                        <h5 className="font-black text-slate-800 dark:text-white text-sm mt-1.5">{ch.name}</h5>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <button type="button" onClick={() => openEditChannel(ch)} className="p-1 text-slate-400 hover:text-indigo-600"><Edit2 className="w-3.5 h-3.5" /></button>
                                        <button type="button" onClick={() => { deleteAdChannel(ch.id); onDataChanged(); showToast('کانال حذف شد.', 'info'); }} className="p-1 text-slate-400 hover:text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                                    </div>
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-3">
                                    <span>بودجه: <b className="text-slate-700 dark:text-slate-200">{formatTomanCompact(ch.monthlyBudget)} تومان</b></span>
                                    {ch.ownerName && <span>مسئول: <b>{ch.ownerName}</b></span>}
                                </div>
                                <div className="flex flex-wrap gap-1">
                                    {(ch.sourceKeywords || []).map((kw) => (
                                        <span key={kw} className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                                            #{kw}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* 3. Connect Leads & Unmapped Sources to Ad Channels */}
            {activeView === 'connect' && (
                <div className="space-y-5">
                    {report.unmappedReferences.length > 0 && (
                        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-amber-200 dark:border-amber-800 space-y-3">
                            <h4 className="font-black text-sm text-amber-800 dark:text-amber-300">
                                منابع ثبت‌شده در سرنخ‌ها که هنوز به کانال رسمی متصل نشده‌اند ({report.unmappedReferences.length.toLocaleString('fa-IR')})
                            </h4>
                            <p className="text-xs text-slate-500">
                                با اتصال یک منبع متنی به کانال تبلیغاتی، تمام سرنخ‌ها و فروش‌های مرتبط به‌طور خودکار در گزارش فروش کانال تجمیع می‌شوند.
                            </p>
                            <div className="space-y-2">
                                {report.unmappedReferences.map((item) => (
                                    <div key={item.rawReference} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-amber-50/50 dark:bg-slate-900/50 border border-amber-200/60">
                                        <div className="text-xs">
                                            <span className="font-black text-slate-800 dark:text-white">«{item.rawReference}»</span>
                                            <span className="text-slate-500 mr-2">
                                                ({item.leadsCount.toLocaleString('fa-IR')} سرنخ • {item.wonCount.toLocaleString('fa-IR')} خرید موفق)
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <select
                                                value={keywordTargetMap[item.rawReference] || ''}
                                                onChange={(e) =>
                                                    setKeywordTargetMap((prev) => ({
                                                        ...prev,
                                                        [item.rawReference]: e.target.value,
                                                    }))
                                                }
                                                className="px-3 py-1.5 rounded-xl text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white"
                                            >
                                                <option value="">انتخاب کانال مقصد...</option>
                                                {channels.map((ch) => (
                                                    <option key={ch.id} value={ch.id}>{ch.name}</option>
                                                ))}
                                            </select>
                                            <button
                                                type="button"
                                                onClick={() => handleBindReferenceToChannel(item.rawReference, keywordTargetMap[item.rawReference] || '')}
                                                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
                                            >
                                                اتصال منبع
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h4 className="font-black text-sm text-slate-800 dark:text-white">
                                    اتصال مستقیم سرنخ‌های بدون منبع تبلیغاتی ({report.unattributedUsers.length.toLocaleString('fa-IR')})
                                </h4>
                                <p className="text-xs text-slate-400 mt-0.5">
                                    برای هر سرنخ منبع تبلیغاتی را انتخاب کنید تا مستقیماً در پرونده مشتری و گزارش کانال‌ها ذخیره شود.
                                </p>
                            </div>
                            <input
                                value={leadSearch}
                                onChange={(e) => setLeadSearch(e.target.value)}
                                placeholder="جستجو نام، موبایل یا خودرو..."
                                className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white w-64"
                            />
                        </div>

                        {filteredUnattributedUsers.length === 0 ? (
                            <p className="text-xs text-emerald-600 font-bold py-4 text-center">
                                همه سرنخ‌های مطابق جستجو دارای منبع تبلیغاتی متصل هستند.
                            </p>
                        ) : (
                            <div className="divide-y divide-slate-100 dark:divide-slate-700">
                                {filteredUnattributedUsers.map((u) => (
                                    <div key={u.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                                        <div>
                                            <span className="font-black text-slate-800 dark:text-white">{u.FullName || 'بدون نام'}</span>
                                            <span className="text-slate-400 font-mono mr-2">{u.Number}</span>
                                            {u.CarModel && <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 mr-2">{u.CarModel}</span>}
                                            {u.reference && <span className="text-amber-600 mr-2">منبع فعلی: {u.reference}</span>}
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <select
                                                defaultValue=""
                                                disabled={leadAssigningId === u.id}
                                                onChange={(e) => {
                                                    if (e.target.value) handleAssignLeadToChannel(u, e.target.value);
                                                }}
                                                className="px-3 py-1.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white"
                                            >
                                                <option value="">{leadAssigningId === u.id ? 'در حال ذخیره...' : 'انتخاب کانال تبلیغاتی...'}</option>
                                                {channels.map((ch) => (
                                                    <option key={ch.id} value={ch.name}>{ch.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

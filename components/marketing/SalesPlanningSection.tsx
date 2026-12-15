import React, { useMemo, useState } from 'react';
import {
    Target,
    TrendingUp,
    Users,
    Plus,
    Edit2,
    Trash2,
    CheckCircle2,
    Compass,
    Layers,
    Save,
    X,
} from 'lucide-react';
import type {
    AdCampaign,
    AdChannel,
    AnnualSalesPlan,
    CarOrder,
    SalesTarget,
    TargetMarket,
    User,
} from '../../types';
import {
    deleteAnnualSalesPlan,
    deleteSalesTarget,
    deleteTargetMarket,
    saveAnnualSalesPlan,
    saveSalesTarget,
    saveTargetMarket,
} from '../../utils/marketingStrategyStore';
import { computeSalesTargetProgress } from '../../utils/marketingAnalytics';

interface SalesPlanningSectionProps {
    plans: AnnualSalesPlan[];
    targets: SalesTarget[];
    markets: TargetMarket[];
    channels: AdChannel[];
    campaigns: AdCampaign[];
    users: User[];
    orders: CarOrder[];
    carModels: string[];
    staffNames: string[];
    authorName: string;
    onDataChanged: () => void;
    showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const formatToman = (val: number) => {
    if (!val) return '۰';
    if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toLocaleString('fa-IR', { maximumFractionDigits: 2 })} میلیارد`;
    if (val >= 1_000_000) return `${(val / 1_000_000).toLocaleString('fa-IR', { maximumFractionDigits: 1 })} میلیون`;
    return val.toLocaleString('fa-IR');
};

export const SalesPlanningSection: React.FC<SalesPlanningSectionProps> = ({
    plans,
    targets,
    markets,
    channels,
    campaigns,
    users,
    orders,
    carModels,
    staffNames,
    authorName,
    onDataChanged,
    showToast,
}) => {
    const [activeSubTab, setActiveSubTab] = useState<'plans' | 'targets' | 'markets'>('plans');

    // Annual Plan Form State
    const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
    const [planFormOpen, setPlanFormOpen] = useState(false);
    const [planYear, setPlanYear] = useState('1405');
    const [planTitle, setPlanTitle] = useState('');
    const [planUnits, setPlanUnits] = useState('');
    const [planRevenueMillion, setPlanRevenueMillion] = useState('');
    const [q1Units, setQ1Units] = useState('');
    const [q2Units, setQ2Units] = useState('');
    const [q3Units, setQ3Units] = useState('');
    const [q4Units, setQ4Units] = useState('');
    const [planStatus, setPlanStatus] = useState<'ACTIVE' | 'DRAFT' | 'CLOSED'>('ACTIVE');
    const [planNotes, setPlanNotes] = useState('');

    // Sales Target Form State
    const [editingTargetId, setEditingTargetId] = useState<string | null>(null);
    const [targetFormOpen, setTargetFormOpen] = useState(false);
    const [targetPlanId, setTargetPlanId] = useState('');
    const [targetTitle, setTargetTitle] = useState('');
    const [targetPeriodType, setTargetPeriodType] = useState<'ANNUAL' | 'SEASONAL' | 'MONTHLY'>('MONTHLY');
    const [targetPeriodLabel, setTargetPeriodLabel] = useState('');
    const [targetCarModel, setTargetCarModel] = useState('');
    const [targetChannelName, setTargetChannelName] = useState('');
    const [targetUnits, setTargetUnits] = useState('');
    const [targetRevenueMillion, setTargetRevenueMillion] = useState('');
    const [targetOwner, setTargetOwner] = useState('');
    const [targetNotes, setTargetNotes] = useState('');

    // Target Market Form State
    const [editingMarketId, setEditingMarketId] = useState<string | null>(null);
    const [marketFormOpen, setMarketFormOpen] = useState(false);
    const [marketName, setMarketName] = useState('');
    const [marketSegmentType, setMarketSegmentType] = useState('مصرف‌کننده نهایی');
    const [marketRegions, setMarketRegions] = useState('');
    const [marketAgeIncome, setMarketAgeIncome] = useState('');
    const [marketCarsText, setMarketCarsText] = useState('');
    const [marketChannels, setMarketChannels] = useState<string[]>([]);
    const [marketValueProp, setMarketValueProp] = useState('');
    const [marketPriority, setMarketPriority] = useState<'HIGH' | 'MEDIUM' | 'LOW'>('HIGH');

    const { planProgressList, targetProgressList } = useMemo(
        () => computeSalesTargetProgress(plans, targets, users, orders, channels, campaigns),
        [plans, targets, users, orders, channels, campaigns]
    );

    const resetPlanForm = () => {
        setEditingPlanId(null);
        setPlanFormOpen(false);
        setPlanYear('1405');
        setPlanTitle('');
        setPlanUnits('');
        setPlanRevenueMillion('');
        setQ1Units('');
        setQ2Units('');
        setQ3Units('');
        setQ4Units('');
        setPlanStatus('ACTIVE');
        setPlanNotes('');
    };

    const handleSavePlan = (e: React.FormEvent) => {
        e.preventDefault();
        if (!planTitle.trim() || !planYear.trim()) {
            showToast('لطفاً عنوان برنامه و سال مالی را وارد کنید.', 'error');
            return;
        }
        const now = new Date().toISOString();
        const existing = editingPlanId ? plans.find((p) => p.id === editingPlanId) : null;
        const payload: AnnualSalesPlan = {
            id: editingPlanId || `plan_${Date.now()}`,
            fiscalYear: planYear.trim(),
            title: planTitle.trim(),
            totalUnitsTarget: Math.max(0, Number(planUnits) || 0),
            totalRevenueTarget: Math.max(0, Number(planRevenueMillion) || 0) * 1_000_000,
            q1UnitsTarget: Math.max(0, Number(q1Units) || 0),
            q2UnitsTarget: Math.max(0, Number(q2Units) || 0),
            q3UnitsTarget: Math.max(0, Number(q3Units) || 0),
            q4UnitsTarget: Math.max(0, Number(q4Units) || 0),
            status: planStatus,
            strategicNotes: planNotes.trim(),
            createdBy: existing?.createdBy || authorName,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
        };
        saveAnnualSalesPlan(payload);
        onDataChanged();
        resetPlanForm();
        showToast('برنامه سالانه فروش با موفقیت ذخیره شد.', 'success');
    };

    const openEditPlan = (plan: AnnualSalesPlan) => {
        setEditingPlanId(plan.id);
        setPlanYear(plan.fiscalYear);
        setPlanTitle(plan.title);
        setPlanUnits(String(plan.totalUnitsTarget || ''));
        setPlanRevenueMillion(plan.totalRevenueTarget ? String(Math.round(plan.totalRevenueTarget / 1_000_000)) : '');
        setQ1Units(String(plan.q1UnitsTarget || ''));
        setQ2Units(String(plan.q2UnitsTarget || ''));
        setQ3Units(String(plan.q3UnitsTarget || ''));
        setQ4Units(String(plan.q4UnitsTarget || ''));
        setPlanStatus(plan.status);
        setPlanNotes(plan.strategicNotes || '');
        setPlanFormOpen(true);
    };

    const resetTargetForm = () => {
        setEditingTargetId(null);
        setTargetFormOpen(false);
        setTargetPlanId('');
        setTargetTitle('');
        setTargetPeriodType('MONTHLY');
        setTargetPeriodLabel('');
        setTargetCarModel('');
        setTargetChannelName('');
        setTargetUnits('');
        setTargetRevenueMillion('');
        setTargetOwner('');
        setTargetNotes('');
    };

    const handleSaveTarget = (e: React.FormEvent) => {
        e.preventDefault();
        if (!targetTitle.trim() || !targetPeriodLabel.trim()) {
            showToast('لطفاً عنوان هدف و دوره زمانی را وارد کنید.', 'error');
            return;
        }
        const now = new Date().toISOString();
        const existing = editingTargetId ? targets.find((t) => t.id === editingTargetId) : null;
        const payload: SalesTarget = {
            id: editingTargetId || `target_${Date.now()}`,
            planId: targetPlanId || undefined,
            title: targetTitle.trim(),
            periodType: targetPeriodType,
            periodLabel: targetPeriodLabel.trim(),
            carModel: targetCarModel.trim() || undefined,
            channelName: targetChannelName.trim() || undefined,
            targetUnits: Math.max(0, Number(targetUnits) || 0),
            targetRevenue: Math.max(0, Number(targetRevenueMillion) || 0) * 1_000_000,
            responsibleOwner: targetOwner.trim() || undefined,
            notes: targetNotes.trim() || undefined,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
        };
        saveSalesTarget(payload);
        onDataChanged();
        resetTargetForm();
        showToast('هدف فروش با موفقیت ثبت شد.', 'success');
    };

    const openEditTarget = (t: SalesTarget) => {
        setEditingTargetId(t.id);
        setTargetPlanId(t.planId || '');
        setTargetTitle(t.title);
        setTargetPeriodType(t.periodType);
        setTargetPeriodLabel(t.periodLabel);
        setTargetCarModel(t.carModel || '');
        setTargetChannelName(t.channelName || '');
        setTargetUnits(String(t.targetUnits || ''));
        setTargetRevenueMillion(t.targetRevenue ? String(Math.round(t.targetRevenue / 1_000_000)) : '');
        setTargetOwner(t.responsibleOwner || '');
        setTargetNotes(t.notes || '');
        setTargetFormOpen(true);
    };

    const resetMarketForm = () => {
        setEditingMarketId(null);
        setMarketFormOpen(false);
        setMarketName('');
        setMarketSegmentType('مصرف‌کننده نهایی');
        setMarketRegions('');
        setMarketAgeIncome('');
        setMarketCarsText('');
        setMarketChannels([]);
        setMarketValueProp('');
        setMarketPriority('HIGH');
    };

    const handleSaveMarket = (e: React.FormEvent) => {
        e.preventDefault();
        if (!marketName.trim()) {
            showToast('لطفاً نام بازار هدف را وارد کنید.', 'error');
            return;
        }
        const now = new Date().toISOString();
        const existing = editingMarketId ? markets.find((m) => m.id === editingMarketId) : null;
        const payload: TargetMarket = {
            id: editingMarketId || `mkt_${Date.now()}`,
            name: marketName.trim(),
            segmentType: marketSegmentType.trim(),
            targetRegions: marketRegions.trim(),
            ageIncomeProfile: marketAgeIncome.trim(),
            preferredCarModels: marketCarsText.split(/[،,]/).map((s) => s.trim()).filter(Boolean),
            preferredChannels: marketChannels,
            valueProposition: marketValueProp.trim(),
            priority: marketPriority,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
        };
        saveTargetMarket(payload);
        onDataChanged();
        resetMarketForm();
        showToast('بازار هدف با موفقیت ذخیره شد.', 'success');
    };

    const openEditMarket = (m: TargetMarket) => {
        setEditingMarketId(m.id);
        setMarketName(m.name);
        setMarketSegmentType(m.segmentType);
        setMarketRegions(m.targetRegions);
        setMarketAgeIncome(m.ageIncomeProfile);
        setMarketCarsText((m.preferredCarModels || []).join('، '));
        setMarketChannels(m.preferredChannels || []);
        setMarketValueProp(m.valueProposition);
        setMarketPriority(m.priority);
        setMarketFormOpen(true);
    };

    return (
        <div className="space-y-6">
            {/* Sub-tab Pills */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-800 p-3 rounded-2xl border border-slate-200 dark:border-slate-700">
                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() => setActiveSubTab('plans')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                            activeSubTab === 'plans'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        <Compass className="w-4 h-4" />
                        <span>برنامه سالانه فروش ({plans.length.toLocaleString('fa-IR')})</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveSubTab('targets')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                            activeSubTab === 'targets'
                                ? 'bg-emerald-600 text-white shadow-sm'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        <Target className="w-4 h-4" />
                        <span>اهداف فروش ({targets.length.toLocaleString('fa-IR')})</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveSubTab('markets')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                            activeSubTab === 'markets'
                                ? 'bg-violet-600 text-white shadow-sm'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        <Users className="w-4 h-4" />
                        <span>تعریف بازار هدف ({markets.length.toLocaleString('fa-IR')})</span>
                    </button>
                </div>

                <button
                    type="button"
                    onClick={() => {
                        if (activeSubTab === 'plans') {
                            resetPlanForm();
                            setPlanFormOpen(true);
                        } else if (activeSubTab === 'targets') {
                            resetTargetForm();
                            setTargetFormOpen(true);
                        } else {
                            resetMarketForm();
                            setMarketFormOpen(true);
                        }
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                >
                    <Plus className="w-4 h-4" />
                    <span>
                        {activeSubTab === 'plans'
                            ? 'تعریف برنامه سالانه جدید'
                            : activeSubTab === 'targets'
                            ? 'ثبت هدف فروش جدید'
                            : 'تعریف سگمنت بازار هدف'}
                    </span>
                </button>
            </div>

            {/* 1. Annual Sales Plans */}
            {activeSubTab === 'plans' && (
                <div className="space-y-4">
                    {planFormOpen && (
                        <form onSubmit={handleSavePlan} className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-indigo-200 dark:border-indigo-800 space-y-4 shadow-sm">
                            <div className="flex items-center justify-between">
                                <h4 className="font-black text-slate-800 dark:text-white text-sm">
                                    {editingPlanId ? 'ویرایش برنامه سالانه فروش' : 'تعریف برنامه سالانه فروش'}
                                </h4>
                                <button type="button" onClick={resetPlanForm} className="text-slate-400 hover:text-slate-600">
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">سال مالی *</label>
                                    <input
                                        value={planYear}
                                        onChange={(e) => setPlanYear(e.target.value)}
                                        placeholder="مثلاً 1405"
                                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white"
                                        required
                                    />
                                </div>
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">عنوان برنامه *</label>
                                    <input
                                        value={planTitle}
                                        onChange={(e) => setPlanTitle(e.target.value)}
                                        placeholder="مثلاً برنامه جامع فروش و توسعه بازار ۱۴۰۵"
                                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white"
                                        required
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">وضعیت</label>
                                    <select
                                        value={planStatus}
                                        onChange={(e) => setPlanStatus(e.target.value as any)}
                                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white"
                                    >
                                        <option value="ACTIVE">فعال</option>
                                        <option value="DRAFT">پیش‌نویس</option>
                                        <option value="CLOSED">بسته‌شده</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">هدف کل تعداد فروش (دستگاه)</label>
                                    <input
                                        type="number"
                                        value={planUnits}
                                        onChange={(e) => setPlanUnits(e.target.value)}
                                        placeholder="مثلاً 240"
                                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">هدف کل ریالی (میلیون تومان)</label>
                                    <input
                                        type="number"
                                        value={planRevenueMillion}
                                        onChange={(e) => setPlanRevenueMillion(e.target.value)}
                                        placeholder="مثلاً 350000"
                                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white"
                                    />
                                </div>
                                <div className="sm:col-span-2 grid grid-cols-4 gap-2">
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-500 mb-1">بهار (تعداد)</label>
                                        <input type="number" value={q1Units} onChange={(e) => setQ1Units(e.target.value)} className="w-full px-2 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-500 mb-1">تابستان</label>
                                        <input type="number" value={q2Units} onChange={(e) => setQ2Units(e.target.value)} className="w-full px-2 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-500 mb-1">پاییز</label>
                                        <input type="number" value={q3Units} onChange={(e) => setQ3Units(e.target.value)} className="w-full px-2 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-bold text-slate-500 mb-1">زمستان</label>
                                        <input type="number" value={q4Units} onChange={(e) => setQ4Units(e.target.value)} className="w-full px-2 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                    </div>
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">استراتژی و یادداشت‌های اجرایی</label>
                                <textarea
                                    rows={2}
                                    value={planNotes}
                                    onChange={(e) => setPlanNotes(e.target.value)}
                                    placeholder="اولویت مدل‌های خودرو، سیاست تخفیف یا برنامه‌های فصلی..."
                                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white"
                                />
                            </div>
                            <div className="flex justify-end gap-2">
                                <button type="button" onClick={resetPlanForm} className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200">
                                    انصراف
                                </button>
                                <button type="submit" className="px-5 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5">
                                    <Save className="w-4 h-4" />
                                    <span>ذخیره برنامه سالانه</span>
                                </button>
                            </div>
                        </form>
                    )}

                    {planProgressList.length === 0 ? (
                        <div className="bg-white dark:bg-slate-800 p-10 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center">
                            <Compass className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">هنوز برنامه سالانه فروشی تعریف نشده است.</p>
                            <p className="text-xs text-slate-400 mt-1">برای مقایسه عملکرد واقعی فروش و سفارش‌ها با اهداف سالانه، اولین برنامه را ایجاد کنید.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                            {planProgressList.map(({ plan, actualUnits, actualRevenue, unitsProgressPercent, revenueProgressPercent }) => (
                                <div key={plan.id} className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-4">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                                                    سال {plan.fiscalYear}
                                                </span>
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                    plan.status === 'ACTIVE'
                                                        ? 'bg-emerald-100 text-emerald-700'
                                                        : plan.status === 'DRAFT'
                                                        ? 'bg-amber-100 text-amber-700'
                                                        : 'bg-slate-200 text-slate-700'
                                                }`}>
                                                    {plan.status === 'ACTIVE' ? 'فعال' : plan.status === 'DRAFT' ? 'پیش‌نویس' : 'بسته‌شده'}
                                                </span>
                                            </div>
                                            <h5 className="font-black text-slate-800 dark:text-white text-sm mt-1.5">{plan.title}</h5>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <button type="button" onClick={() => openEditPlan(plan)} className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50" title="ویرایش">
                                                <Edit2 className="w-4 h-4" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    deleteAnnualSalesPlan(plan.id);
                                                    onDataChanged();
                                                    showToast('برنامه سالانه حذف شد.', 'info');
                                                }}
                                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                                title="حذف"
                                            >
                                                <Trash2 className="w-4 h-4" />
                                            </button>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700">
                                            <div className="flex justify-between text-[11px] font-bold text-slate-500">
                                                <span>تحقق تعدادی</span>
                                                <span className="text-indigo-600 font-mono">{unitsProgressPercent}٪</span>
                                            </div>
                                            <div className="mt-1 text-sm font-black text-slate-800 dark:text-white font-mono">
                                                {actualUnits.toLocaleString('fa-IR')} / {plan.totalUnitsTarget.toLocaleString('fa-IR')} دستگاه
                                            </div>
                                            <div className="mt-2 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                                <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${Math.min(100, unitsProgressPercent)}%` }} />
                                            </div>
                                        </div>
                                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700">
                                            <div className="flex justify-between text-[11px] font-bold text-slate-500">
                                                <span>تحقق ریالی</span>
                                                <span className="text-emerald-600 font-mono">{revenueProgressPercent}٪</span>
                                            </div>
                                            <div className="mt-1 text-sm font-black text-slate-800 dark:text-white font-mono truncate">
                                                {formatToman(actualRevenue)} / {formatToman(plan.totalRevenueTarget)}
                                            </div>
                                            <div className="mt-2 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                                <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${Math.min(100, revenueProgressPercent)}%` }} />
                                            </div>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-4 gap-2 text-center">
                                        {[
                                            { label: 'بهار', val: plan.q1UnitsTarget },
                                            { label: 'تابستان', val: plan.q2UnitsTarget },
                                            { label: 'پاییز', val: plan.q3UnitsTarget },
                                            { label: 'زمستان', val: plan.q4UnitsTarget },
                                        ].map((q) => (
                                            <div key={q.label} className="p-2 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/50">
                                                <div className="text-[10px] font-bold text-slate-500">{q.label}</div>
                                                <div className="text-xs font-black text-indigo-700 dark:text-indigo-300 font-mono mt-0.5">{q.val.toLocaleString('fa-IR')}</div>
                                            </div>
                                        ))}
                                    </div>

                                    {plan.strategicNotes && (
                                        <p className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/40 p-2.5 rounded-xl">
                                            {plan.strategicNotes}
                                        </p>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* 2. Sales Targets */}
            {activeSubTab === 'targets' && (
                <div className="space-y-4">
                    {targetFormOpen && (
                        <form onSubmit={handleSaveTarget} className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-emerald-200 dark:border-emerald-800 space-y-4 shadow-sm">
                            <div className="flex items-center justify-between">
                                <h4 className="font-black text-slate-800 dark:text-white text-sm">
                                    {editingTargetId ? 'ویرایش هدف فروش' : 'ثبت هدف فروش جدید'}
                                </h4>
                                <button type="button" onClick={resetTargetForm} className="text-slate-400 hover:text-slate-600">
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">عنوان هدف *</label>
                                    <input value={targetTitle} onChange={(e) => setTargetTitle(e.target.value)} placeholder="مثلاً هدف فروش تیگو ۷ پرو — پاییز" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" required />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">نوع دوره</label>
                                    <select value={targetPeriodType} onChange={(e) => setTargetPeriodType(e.target.value as any)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                                        <option value="MONTHLY">ماهانه</option>
                                        <option value="SEASONAL">فصلی</option>
                                        <option value="ANNUAL">سالانه</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">برچسب دوره *</label>
                                    <input value={targetPeriodLabel} onChange={(e) => setTargetPeriodLabel(e.target.value)} placeholder="مثلاً مهر ۱۴۰۵" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" required />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">مدل خودرو (اختیاری)</label>
                                    <input list="planning-car-models" value={targetCarModel} onChange={(e) => setTargetCarModel(e.target.value)} placeholder="همه خودروها" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                    <datalist id="planning-car-models">
                                        {carModels.map((m) => <option key={m} value={m} />)}
                                    </datalist>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">کانال تبلیغاتی (اختیاری)</label>
                                    <select value={targetChannelName} onChange={(e) => setTargetChannelName(e.target.value)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                                        <option value="">همه کانال‌ها</option>
                                        {channels.map((ch) => <option key={ch.id} value={ch.name}>{ch.name}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">تعداد هدف (دستگاه)</label>
                                    <input type="number" value={targetUnits} onChange={(e) => setTargetUnits(e.target.value)} placeholder="مثلاً 20" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">هدف ریالی (میلیون تومان)</label>
                                    <input type="number" value={targetRevenueMillion} onChange={(e) => setTargetRevenueMillion(e.target.value)} placeholder="مثلاً 40000" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">مسئول تحقق هدف</label>
                                    <input list="planning-staff-names" value={targetOwner} onChange={(e) => setTargetOwner(e.target.value)} placeholder="نام کارشناس / مدیر" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                    <datalist id="planning-staff-names">
                                        {staffNames.map((n) => <option key={n} value={n} />)}
                                    </datalist>
                                </div>
                                {plans.length > 0 && (
                                    <div>
                                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">اتصال به برنامه سالانه</label>
                                        <select value={targetPlanId} onChange={(e) => setTargetPlanId(e.target.value)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                                            <option value="">بدون انتخاب</option>
                                            {plans.map((p) => <option key={p.id} value={p.id}>{p.title} ({p.fiscalYear})</option>)}
                                        </select>
                                    </div>
                                )}
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">توضیحات</label>
                                    <input value={targetNotes} onChange={(e) => setTargetNotes(e.target.value)} placeholder="جزئیات تکمیلی..." className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                            </div>
                            <div className="flex justify-end gap-2">
                                <button type="button" onClick={resetTargetForm} className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200">انصراف</button>
                                <button type="submit" className="px-5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5">
                                    <Save className="w-4 h-4" />
                                    <span>ذخیره هدف فروش</span>
                                </button>
                            </div>
                        </form>
                    )}

                    {targetProgressList.length === 0 ? (
                        <div className="bg-white dark:bg-slate-800 p-10 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center">
                            <Target className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">هنوز هدف فروشی ثبت نشده است.</p>
                            <p className="text-xs text-slate-400 mt-1">می‌توانید اهداف ماهانه یا فصلی را به تفکیک خودرو و کانال تبلیغاتی ثبت و پایش کنید.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {targetProgressList.map(({ target, actualUnits, actualRevenue, unitsProgressPercent, revenueProgressPercent }) => (
                                <div key={target.id} className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3 shadow-xs">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="flex flex-wrap gap-1.5">
                                                <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                    {target.periodLabel}
                                                </span>
                                                {target.carModel && (
                                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                                                        {target.carModel}
                                                    </span>
                                                )}
                                                {target.channelName && (
                                                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                                        {target.channelName}
                                                    </span>
                                                )}
                                            </div>
                                            <h5 className="font-black text-slate-800 dark:text-white text-sm mt-1.5">{target.title}</h5>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <button type="button" onClick={() => openEditTarget(target)} className="p-1 text-slate-400 hover:text-emerald-600"><Edit2 className="w-3.5 h-3.5" /></button>
                                            <button type="button" onClick={() => { deleteSalesTarget(target.id); onDataChanged(); showToast('هدف فروش حذف شد.', 'info'); }} className="p-1 text-slate-400 hover:text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                                        </div>
                                    </div>

                                    <div className="space-y-2 text-xs">
                                        <div>
                                            <div className="flex justify-between font-bold text-slate-600 dark:text-slate-300">
                                                <span>تعداد محقق‌شده: {actualUnits.toLocaleString('fa-IR')} از {target.targetUnits.toLocaleString('fa-IR')}</span>
                                                <span className="text-emerald-600 font-mono">{unitsProgressPercent}٪</span>
                                            </div>
                                            <div className="mt-1 h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                                                <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(100, unitsProgressPercent)}%` }} />
                                            </div>
                                        </div>
                                        {target.targetRevenue > 0 && (
                                            <div>
                                                <div className="flex justify-between font-bold text-slate-600 dark:text-slate-300">
                                                    <span>فروش ریالی: {formatToman(actualRevenue)}</span>
                                                    <span className="text-indigo-600 font-mono">{revenueProgressPercent}٪</span>
                                                </div>
                                                <div className="mt-1 h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                                                    <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${Math.min(100, revenueProgressPercent)}%` }} />
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {target.responsibleOwner && (
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-700">
                                            مسئول: <span className="font-bold text-slate-700 dark:text-slate-200">{target.responsibleOwner}</span>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* 3. Target Markets */}
            {activeSubTab === 'markets' && (
                <div className="space-y-4">
                    {marketFormOpen && (
                        <form onSubmit={handleSaveMarket} className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-violet-200 dark:border-violet-800 space-y-4 shadow-sm">
                            <div className="flex items-center justify-between">
                                <h4 className="font-black text-slate-800 dark:text-white text-sm">
                                    {editingMarketId ? 'ویرایش بازار هدف' : 'تعریف سگمنت و بازار هدف جدید'}
                                </h4>
                                <button type="button" onClick={resetMarketForm} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">نام بازار هدف *</label>
                                    <input value={marketName} onChange={(e) => setMarketName(e.target.value)} placeholder="مثلاً خریداران کراس‌اوور خانوادگی غرب تهران" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" required />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">نوع بخش بازار</label>
                                    <input value={marketSegmentType} onChange={(e) => setMarketSegmentType(e.target.value)} placeholder="مصرف‌کننده / سرمایه‌گذار / سازمانی" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">اولویت</label>
                                    <select value={marketPriority} onChange={(e) => setMarketPriority(e.target.value as any)} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white">
                                        <option value="HIGH">اولویت بالا</option>
                                        <option value="MEDIUM">اولویت متوسط</option>
                                        <option value="LOW">اولویت پایین</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">مناطق جغرافیایی هدف</label>
                                    <input value={marketRegions} onChange={(e) => setMarketRegions(e.target.value)} placeholder="مثلاً تهران، البرز، اصفهان" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">پروفایل سنی و توان مالی</label>
                                    <input value={marketAgeIncome} onChange={(e) => setMarketAgeIncome(e.target.value)} placeholder="مثلاً ۳۰ تا ۵۰ سال — بودجه ۲ تا ۴ میلیارد" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">خودروهای متناسب (با ویرگول جدا کنید)</label>
                                    <input value={marketCarsText} onChange={(e) => setMarketCarsText(e.target.value)} placeholder="مثلاً تیگو ۸ پرو، فونیکس FX" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">کانال‌های تبلیغاتی مؤثر برای این بازار</label>
                                <div className="flex flex-wrap gap-2">
                                    {channels.map((ch) => {
                                        const selected = marketChannels.includes(ch.name);
                                        return (
                                            <button
                                                key={ch.id}
                                                type="button"
                                                onClick={() =>
                                                    setMarketChannels((prev) =>
                                                        selected ? prev.filter((x) => x !== ch.name) : [...prev, ch.name]
                                                    )
                                                }
                                                className={`px-3 py-1 rounded-full text-xs font-bold border transition ${
                                                    selected
                                                        ? 'bg-violet-600 text-white border-violet-600'
                                                        : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                                }`}
                                            >
                                                {ch.name}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">پیام کلیدی و ارزش پیشنهادی</label>
                                <textarea rows={2} value={marketValueProp} onChange={(e) => setMarketValueProp(e.target.value)} placeholder="چرا این بخش بازار باید از نمایندگی ما خرید کند؟ (تحویل فوری، اقساط منعطف، گارانتی...)" className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white" />
                            </div>
                            <div className="flex justify-end gap-2">
                                <button type="button" onClick={resetMarketForm} className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200">انصراف</button>
                                <button type="submit" className="px-5 py-2 rounded-xl text-xs font-black bg-violet-600 hover:bg-violet-700 text-white flex items-center gap-1.5">
                                    <Save className="w-4 h-4" />
                                    <span>ذخیره بازار هدف</span>
                                </button>
                            </div>
                        </form>
                    )}

                    {markets.length === 0 ? (
                        <div className="bg-white dark:bg-slate-800 p-10 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center">
                            <Layers className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">هنوز بازار هدفی تعریف نشده است.</p>
                            <p className="text-xs text-slate-400 mt-1">بخش‌های مشتریان، مناطق جغرافیایی و پیام‌های تبلیغاتی متناسب با هر سگمنت را تعریف کنید.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {markets.map((m) => (
                                <div key={m.id} className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3 shadow-xs">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                                    m.priority === 'HIGH'
                                                        ? 'bg-rose-100 text-rose-700'
                                                        : m.priority === 'MEDIUM'
                                                        ? 'bg-amber-100 text-amber-700'
                                                        : 'bg-slate-100 text-slate-600'
                                                }`}>
                                                    {m.priority === 'HIGH' ? 'اولویت بالا' : m.priority === 'MEDIUM' ? 'اولویت متوسط' : 'اولویت پایین'}
                                                </span>
                                                <span className="text-[11px] font-bold text-violet-600">{m.segmentType}</span>
                                            </div>
                                            <h5 className="font-black text-slate-800 dark:text-white text-sm mt-1">{m.name}</h5>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <button type="button" onClick={() => openEditMarket(m)} className="p-1 text-slate-400 hover:text-violet-600"><Edit2 className="w-4 h-4" /></button>
                                            <button type="button" onClick={() => { deleteTargetMarket(m.id); onDataChanged(); showToast('بازار هدف حذف شد.', 'info'); }} className="p-1 text-slate-400 hover:text-rose-600"><Trash2 className="w-4 h-4" /></button>
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300">
                                        <div><span className="text-slate-400">منطقه:</span> {m.targetRegions || 'ثبت‌نشده'}</div>
                                        <div><span className="text-slate-400">پروفایل:</span> {m.ageIncomeProfile || 'ثبت‌نشده'}</div>
                                    </div>
                                    {m.preferredCarModels.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5">
                                            {m.preferredCarModels.map((c) => (
                                                <span key={c} className="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300">{c}</span>
                                            ))}
                                        </div>
                                    )}
                                    {m.preferredChannels.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5">
                                            {m.preferredChannels.map((c) => (
                                                <span key={c} className="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 flex items-center gap-1">
                                                    <CheckCircle2 className="w-3 h-3" />
                                                    {c}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    {m.valueProposition && (
                                        <p className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50 p-2.5 rounded-xl">
                                            {m.valueProposition}
                                        </p>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

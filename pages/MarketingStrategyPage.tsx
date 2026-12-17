import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Compass,
    Share2,
    Radio,
    Megaphone,
    BarChart3,
    FileSpreadsheet,
    Bell,
    RefreshCw,
    ArrowUpLeft,
} from 'lucide-react';
import type {
    AdCampaign,
    AdChannel,
    AnnualSalesPlan,
    Car,
    CarOrder,
    MyProfile,
    PublishedContent,
    SalesTarget,
    StaffUser,
    TargetMarket,
    User,
    WeeklyDigitalReport,
} from '../types';
import {
    adCampaignsService,
    carOrdersService,
    getCars,
    getStaffUsers,
    getUsers,
} from '../services/api';
import {
    MARKETING_STRATEGY_EVENT,
    getAdChannels,
    getAnnualSalesPlans,
    getPublishedContentList,
    getSalesTargets,
    getTargetMarkets,
    getWeeklyDigitalReports,
} from '../utils/marketingStrategyStore';
import { getStaffDisplayNames } from '../utils/crmRequestsStore';
import { SalesPlanningSection } from '../components/marketing/SalesPlanningSection';
import { ContentCalendarSection } from '../components/marketing/ContentCalendarSection';
import { ChannelAttributionSection } from '../components/marketing/ChannelAttributionSection';
import Spinner from '../components/Spinner';

interface MarketingStrategyPageProps {
    loggedInUser?: MyProfile | null;
    onNavigate?: (page: string) => void;
    initialTab?: 'planning' | 'content' | 'channels';
}

const MarketingStrategyPage: React.FC<MarketingStrategyPageProps> = ({
    loggedInUser,
    onNavigate,
    initialTab = 'planning',
}) => {
    const [activeTab, setActiveTab] = useState<'planning' | 'content' | 'channels'>(initialTab);
    const [loading, setLoading] = useState(true);
    const [users, setUsers] = useState<User[]>([]);
    const [orders, setOrders] = useState<CarOrder[]>([]);
    const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
    const [cars, setCars] = useState<Car[]>([]);
    const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);

    const [plans, setPlans] = useState<AnnualSalesPlan[]>(() => getAnnualSalesPlans());
    const [targets, setTargets] = useState<SalesTarget[]>(() => getSalesTargets());
    const [markets, setMarkets] = useState<TargetMarket[]>(() => getTargetMarkets());
    const [channels, setChannels] = useState<AdChannel[]>(() => getAdChannels());
    const [contents, setContents] = useState<PublishedContent[]>(() => getPublishedContentList());
    const [weeklyReports, setWeeklyReports] = useState<WeeklyDigitalReport[]>(() => getWeeklyDigitalReports());

    const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

    const showToast = useCallback((msg: string, type: 'success' | 'error' | 'info' = 'info') => {
        setToast({ msg, type });
        setTimeout(() => setToast(null), 3500);
    }, []);

    const reloadLocalStrategy = useCallback(() => {
        setPlans(getAnnualSalesPlans());
        setTargets(getSalesTargets());
        setMarkets(getTargetMarkets());
        setChannels(getAdChannels());
        setContents(getPublishedContentList());
        setWeeklyReports(getWeeklyDigitalReports());
    }, []);

    const loadLiveBackendData = useCallback(async () => {
        setLoading(true);
        try {
            const [uList, oList, cList, carList, staffList] = await Promise.all([
                getUsers({ items: 'all' }).catch(() => [] as User[]),
                carOrdersService.getAll().catch(() => [] as CarOrder[]),
                adCampaignsService.getAll().catch(() => [] as AdCampaign[]),
                getCars().catch(() => [] as Car[]),
                getStaffUsers().catch(() => [] as StaffUser[]),
            ]);
            setUsers(Array.isArray(uList) ? uList : []);
            setOrders(Array.isArray(oList) ? oList : []);
            setCampaigns(Array.isArray(cList) ? cList : []);
            setCars(Array.isArray(carList) ? carList : []);
            setStaffUsers(Array.isArray(staffList) ? staffList : []);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadLiveBackendData();
        window.addEventListener(MARKETING_STRATEGY_EVENT, reloadLocalStrategy);
        return () => window.removeEventListener(MARKETING_STRATEGY_EVENT, reloadLocalStrategy);
    }, [loadLiveBackendData, reloadLocalStrategy]);

    const authorName = loggedInUser?.full_name || loggedInUser?.username || 'کاربر سیستم';
    const carModels = useMemo(() => {
        const set = new Set<string>();
        cars.forEach((c) => c.name && set.add(c.name));
        users.forEach((u) => u.CarModel && set.add(u.CarModel));
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'fa'));
    }, [cars, users]);

    const staffNames = useMemo(() => getStaffDisplayNames(staffUsers, loggedInUser), [staffUsers, loggedInUser]);

    return (
        <div className="space-y-6 animate-fadeIn pb-10">
            {toast && (
                <div
                    className={`fixed bottom-6 left-6 z-50 px-4 py-3 rounded-2xl shadow-xl text-xs font-black text-white ${
                        toast.type === 'success'
                            ? 'bg-emerald-600'
                            : toast.type === 'error'
                            ? 'bg-rose-600'
                            : 'bg-slate-800'
                    }`}
                >
                    {toast.msg}
                </div>
            )}

            {/* Header */}
            <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-xs flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h1 className="text-xl font-black text-slate-800 dark:text-white flex items-center gap-2.5">
                        <Compass className="w-6 h-6 text-indigo-600" />
                        <span>برنامه‌ریزی فروش، محتوا و کانال‌های تبلیغاتی</span>
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        مدیریت برنامه سالانه فروش، اهداف، بازار هدف، تقویم انتشار محتوا، گزارش هفتگی وب‌سایت/شبکه‌ها و اتصال سرنخ‌ها به کانال‌های فروش
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {onNavigate && (
                        <>
                            <button
                                type="button"
                                onClick={() => onNavigate('advertising-campaigns')}
                                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 flex items-center gap-1 cursor-pointer"
                            >
                                <Megaphone className="w-3.5 h-3.5" />
                                <span>کمپین‌ها</span>
                                <ArrowUpLeft className="w-3 h-3" />
                            </button>
                            <button
                                type="button"
                                onClick={() => onNavigate('advertising-report')}
                                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 flex items-center gap-1 cursor-pointer"
                            >
                                <BarChart3 className="w-3.5 h-3.5" />
                                <span>عملکرد تبلیغات</span>
                                <ArrowUpLeft className="w-3 h-3" />
                            </button>
                            <button
                                type="button"
                                onClick={() => onNavigate('conditions')}
                                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 flex items-center gap-1 cursor-pointer"
                            >
                                <FileSpreadsheet className="w-3.5 h-3.5" />
                                <span>بخشنامه‌های فروش</span>
                                <ArrowUpLeft className="w-3 h-3" />
                            </button>
                            <button
                                type="button"
                                onClick={() => onNavigate('announcements')}
                                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 flex items-center gap-1 cursor-pointer"
                            >
                                <Bell className="w-3.5 h-3.5" />
                                <span>اطلاعیه‌ها</span>
                                <ArrowUpLeft className="w-3 h-3" />
                            </button>
                        </>
                    )}
                    <button
                        type="button"
                        onClick={loadLiveBackendData}
                        disabled={loading}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 flex items-center gap-1.5 cursor-pointer"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                        <span>بروزرسانی آمار</span>
                    </button>
                </div>
            </div>

            {/* Primary 3 Tabs */}
            <div className="flex flex-wrap gap-2 bg-slate-100 dark:bg-slate-900/70 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-700">
                <button
                    type="button"
                    onClick={() => setActiveTab('planning')}
                    className={`flex-1 min-w-[180px] px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer ${
                        activeTab === 'planning'
                            ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-800'
                    }`}
                >
                    <Compass className="w-4 h-4" />
                    <span>برنامه سالانه، اهداف و بازار هدف</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('content')}
                    className={`flex-1 min-w-[180px] px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer ${
                        activeTab === 'content'
                            ? 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-300 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-800'
                    }`}
                >
                    <Share2 className="w-4 h-4" />
                    <span>محتوای منتشرشده و گزارش هفتگی سایت/شبکه</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('channels')}
                    className={`flex-1 min-w-[180px] px-4 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer ${
                        activeTab === 'channels'
                            ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-800'
                    }`}
                >
                    <Radio className="w-4 h-4" />
                    <span>کانال‌ها، اتصال سرنخ و گزارش فروش کانال</span>
                </button>
            </div>

            {loading && users.length === 0 ? (
                <div className="py-16 flex justify-center">
                    <Spinner />
                </div>
            ) : (
                <>
                    {activeTab === 'planning' && (
                        <SalesPlanningSection
                            plans={plans}
                            targets={targets}
                            markets={markets}
                            channels={channels}
                            campaigns={campaigns}
                            users={users}
                            orders={orders}
                            carModels={carModels}
                            staffNames={staffNames}
                            authorName={authorName}
                            onDataChanged={reloadLocalStrategy}
                            showToast={showToast}
                        />
                    )}
                    {activeTab === 'content' && (
                        <ContentCalendarSection
                            contents={contents}
                            weeklyReports={weeklyReports}
                            channels={channels}
                            campaigns={campaigns}
                            carModels={carModels}
                            authorName={authorName}
                            onDataChanged={reloadLocalStrategy}
                            showToast={showToast}
                        />
                    )}
                    {activeTab === 'channels' && (
                        <ChannelAttributionSection
                            channels={channels}
                            campaigns={campaigns}
                            users={users}
                            orders={orders}
                            onDataChanged={reloadLocalStrategy}
                            onUsersChanged={setUsers}
                            showToast={showToast}
                        />
                    )}
                </>
            )}
        </div>
    );
};

export default MarketingStrategyPage;

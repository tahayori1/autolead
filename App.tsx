
import React, { useState, useEffect, useMemo } from 'react';
import { getHiddenMenuItems, MANDATORY_MENU_ITEMS } from './utils/menuConfig';
import { hydrateAllAppStoresFromMysql, resetMysqlHydrationState } from './services/mysqlAppStoreClient';

import { Wallet, Clock, Sparkles, Layers, Phone, Info, Boxes, RefreshCw, FileText, Megaphone, Landmark, Bot, Store, Car, FileSpreadsheet, Compass, MessageSquare, Globe, Network, ClipboardCheck, Plug, UserCheck, Shuffle, Search, X } from 'lucide-react';
import HomePage from './pages/HomePage';
import AiAssistantPage from './pages/AiAssistantPage';
import ExecutiveAiPage from './pages/ExecutiveAiPage';
import ConditionsPage from './pages/ConditionsPage';
import InventoryPage from './pages/InventoryPage';
import AnnouncementsHubPage from './pages/AnnouncementsHubPage';
import UsersPage from './pages/UsersPage';
import SettingsPage from './pages/SettingsPage';
import LoginPage from './pages/LoginPage';
import PublicWebsitePage from './pages/PublicWebsitePage';
import PublicSurveyPage from './pages/PublicSurveyPage';
import CarsPage from './pages/CarsPage';
import CarPricesPage from './pages/CarPricesPage';
import VehicleExitPage from './pages/VehicleExitPage';
import AccessControlPage from './pages/AccessControlPage';
import PollPage from './pages/PollPage';
import ReportsPage from './pages/ReportsPage';
import CommissionPage from './pages/CommissionPage';
import CorrectiveActionsPage from './pages/CorrectiveActionsPage';
import MeetingMinutesPage from './pages/MeetingMinutesPage';
import AnonymousFeedbackPage from './pages/AnonymousFeedbackPage';
import ZeroCarDeliveryPage from './pages/ZeroCarDeliveryPage';
import MyProfilePage from './pages/MyProfilePage';
import NotificationCenterPage from './pages/NotificationCenterPage';
import UsedCarPage from './pages/UsedCarPage';
import CarOrderPage from './pages/CarOrderPage';
import SalaryAdvancePage from './pages/SalaryAdvancePage';
import CollabShowroomsPage from './pages/CollabShowroomsPage';
import { CollabCarsPage } from './pages/CollabCarsPage';
import { AdvertisingPage } from './pages/AdvertisingPage';
import MarketingReportManager from './components/MarketingReportManager';
import AboutPage from './pages/AboutPage';
import AttendancePage from './pages/AttendancePage';
import BankLetterPage from './pages/BankLetterPage';
import LeasingPage from './pages/LeasingPage';
import StorageCenterPage from './pages/StorageCenterPage';
import RequestsHubPage from './pages/RequestsHubPage';
import OperatorCallScoresPage from './pages/OperatorCallScoresPage';
import MarketingStrategyPage from './pages/MarketingStrategyPage';
import OrgChartPage from './pages/OrgChartPage';
import ActivityManagementPage from './pages/ActivityManagementPage';
import McpCenterPage from './pages/McpCenterPage';
import WordpressManagerPage from './pages/WordpressManagerPage';
import SocialMediaDashboardPage from './pages/SocialMediaDashboardPage';
import StaffAnalyticsPage from './pages/StaffAnalyticsPage';
import CounterRotationPage from './pages/CounterRotationPage';
import StaffDutiesPage from './pages/StaffDutiesPage';
import Spinner from './components/Spinner';
import { LogoutIcon } from './components/icons/LogoutIcon';
import { SettingsIcon } from './components/icons/SettingsIcon';
import { UsersIcon } from './components/icons/UsersIcon';
import { ConditionsIcon } from './components/icons/ConditionsIcon';
import { CarIcon } from './components/icons/CarIcon';
import { PriceIcon } from './components/icons/PriceIcon';
import { HomeIcon } from './components/icons/HomeIcon';
import { MoreIcon } from './components/icons/MoreIcon';
import { SunIcon } from './components/icons/SunIcon';
import { MoonIcon } from './components/icons/MoonIcon';
import { ExitFormIcon } from './components/icons/ExitFormIcon';
import { SecurityIcon } from './components/icons/SecurityIcon';
import { PollIcon } from './components/icons/PollIcon';
import { ChartBarIcon } from './components/icons/ChartBarIcon';
import { CalculatorIcon } from './components/icons/CalculatorIcon';
import { ClipboardCheckIcon } from './components/icons/ClipboardCheckIcon';
import { CalendarIcon } from './components/icons/CalendarIcon';
import { SpeakerphoneIcon } from './components/icons/SpeakerphoneIcon';
import { TruckIcon } from './components/icons/TruckIcon';
import { UserIcon } from './components/icons/UserIcon';
import { BadgeIcon } from './components/icons/BadgeIcon';
import { ChatAltIcon } from './components/icons/ChatAltIcon';
import { RocketIcon } from './components/icons/RocketIcon';
import { ClipboardListIcon } from './components/icons/ClipboardListIcon';
import { getMyProfile, recordUserActivity, sendLiveHeartbeatPulse } from './services/api';
import {
    clearAllOfflineApiCache,
    clearCachedProfile,
    getOfflineCacheStats,
    loadCachedProfile,
    type OfflineCacheStats,
} from './utils/offlineCache';
import OfflineStatusBanner, { useOfflineCacheStatus } from './components/OfflineStatusBanner';
import type { MyProfile } from './types';
import AutoRefreshWidget, { REFRESH_OPTIONS, formatRemainingTime } from './components/AutoRefreshWidget';

export type ActiveView = 'home' | 'executive-ai' | 'ai-assistant' | 'announcements' | 'conditions' | 'inventory' | 'users' | 'cars' | 'car-prices' | 'vehicle-exit' | 'settings' | 'access-control' | 'mcp-server' | 'wordpress-manager' | 'social-dashboard' | 'poll' | 'reports' | 'staff-analytics' | 'counter-rotation' | 'staff-duties' | 'operator-scores' | 'commission' | 'corrective-actions' | 'meeting-minutes' | 'leave-requests' | 'attendance' | 'requests' | 'anonymous-feedback' | 'zero-car-delivery' | 'my-profile' | 'customer-club' | 'notification-center' | 'used-cars' | 'car-orders' | 'bank-letter' | 'leasing' | 'salary-advance' | 'overtime' | 'marketing-planning' | 'advertising-report' | 'advertising-campaigns' | 'advertising-sms-campaigns' | 'advertising-gsc' | 'advertising-writer' | 'advertising-titles' | 'advertising-hooks' | 'advertising-ctas' | 'advertising-contact' | 'collaboration' | 'collaboration-cars' | 'storage-center' | 'org-chart' | 'activity-management' | 'about';

interface MenuItemProps {
    label: string;
    icon: React.ReactNode;
    isActive: boolean;
    onClick: () => void;
}

const MenuItem: React.FC<MenuItemProps> = ({ label, icon, isActive, onClick }) => (
    <button
        onClick={onClick}
        className={`w-full flex items-center space-x-3 space-x-reverse px-4 py-3 rounded-xl transition-all duration-200 ${
            isActive 
            ? 'bg-sky-600 text-white shadow-md shadow-sky-200 dark:shadow-none font-bold' 
            : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800 hover:shadow-sm'
        }`}
    >
        {icon}
        <span>{label}</span>
    </button>
);

const App: React.FC = () => {
    const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
    const [showLoginView, setShowLoginView] = useState<boolean>(false);
    const [showPublicWebsite, setShowPublicWebsite] = useState<boolean>(false);
    const [surveyToken, setSurveyToken] = useState<string | null>(() => {
        try {
            const params = new URLSearchParams(window.location.search);
            const fromQuery = params.get('s') || params.get('survey');
            if (fromQuery) return fromQuery;
            const pathMatch = window.location.pathname.match(/^\/s\/([a-zA-Z0-9._-]+)\/?$/);
            return pathMatch ? pathMatch[1] : null;
        } catch {
            return null;
        }
    });
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [activeView, setActiveView] = useState<ActiveView>('home');
    const [userPageInitialFilters, setUserPageInitialFilters] = useState<{ carModel?: string }>({});
    const [carPageInitialFilters, setCarPageInitialFilters] = useState<{ carModel?: string }>({});
    const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
    const [mobileMenuSearch, setMobileMenuSearch] = useState('');
    const [isDataRefreshModalOpen, setIsDataRefreshModalOpen] = useState(false);
    const [isDarkMode, setIsDarkMode] = useState<boolean>(false);
    const [currentUser, setCurrentUser] = useState<MyProfile | null>(null);
    const [offlineCacheStats, setOfflineCacheStats] = useState<OfflineCacheStats>({ count: 0, lastUpdatedMs: null });
    const [isClearingOfflineCache, setIsClearingOfflineCache] = useState<boolean>(false);
    const offlineStatus = useOfflineCacheStatus();
    const hasOfflineOrCacheAlert = offlineStatus.isBrowserOffline || offlineStatus.usingCache;

    // Hidden Menu Items Visibility State
    const [hiddenMenuItems, setHiddenMenuItems] = useState<string[]>(() => getHiddenMenuItems());

    useEffect(() => {
        const handleMenuVisibility = () => {
            setHiddenMenuItems(getHiddenMenuItems());
        };
        window.addEventListener('menu-visibility-changed', handleMenuVisibility);
        return () => window.removeEventListener('menu-visibility-changed', handleMenuVisibility);
    }, []);

    // Global Auto-Refresh States
    const [refreshInterval, setRefreshInterval] = useState<number>(() => {
        const saved = localStorage.getItem('globalRefreshInterval');
        return saved !== null ? Number(saved) : 0;
    });
    const [countdown, setCountdown] = useState<number | null>(null);
    const [isRefreshing, setIsRefreshing] = useState<boolean>(false);


    const triggerManualRefresh = () => {
        setIsRefreshing(true);
        window.dispatchEvent(new CustomEvent('app-refresh'));
        setTimeout(() => setIsRefreshing(false), 800);
    };

    useEffect(() => {
        if (refreshInterval === 0) {
            setCountdown(null);
            return;
        }
        setCountdown(refreshInterval);

        const timer = setInterval(() => {
            setCountdown(prev => {
                if (prev === null) return null;
                if (prev <= 1) {
                    triggerManualRefresh();
                    return refreshInterval;
                }
                return prev - 1;
            });
        }, 1000);

        return () => clearInterval(timer);
    }, [refreshInterval]);

    const handleSetRefreshInterval = (val: number) => {
        setRefreshInterval(val);
        localStorage.setItem('globalRefreshInterval', val.toString());
    };

    // Sidebar Category Toggle states
    const [openCategories, setOpenCategories] = useState<{ [key: string]: boolean }>({
        sales: true,
        crm: true,
        'advertising-group': false,
        ops: false,
        stats: false,
        hr: false,
        system: false,
    });

    const toggleCategory = (category: string) => {
        setOpenCategories(prev => ({
            ...prev,
            [category]: !prev[category]
        }));
    };

    useEffect(() => {
        const token = localStorage.getItem('authToken') || sessionStorage.getItem('authToken');
        const userId = localStorage.getItem('userId') || sessionStorage.getItem('userId');
        if (token && userId) {
            setIsAuthenticated(true);
        }
        setIsLoading(false);

        // Initialize Theme
        if (localStorage.theme === 'dark' || (!('theme' in localStorage) && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
            setIsDarkMode(true);
            document.documentElement.classList.add('dark');
        } else {
            setIsDarkMode(false);
            document.documentElement.classList.remove('dark');
        }
    }, []);

    useEffect(() => {
        if (!isDataRefreshModalOpen) return;
        let cancelled = false;
        getOfflineCacheStats().then(stats => {
            if (!cancelled) setOfflineCacheStats(stats);
        });
        return () => { cancelled = true; };
    }, [isDataRefreshModalOpen]);

    const handleClearOfflineCache = async () => {
        setIsClearingOfflineCache(true);
        try {
            await clearAllOfflineApiCache();
            setOfflineCacheStats({ count: 0, lastUpdatedMs: null });
            window.dispatchEvent(new CustomEvent('app-refresh'));
        } finally {
            setIsClearingOfflineCache(false);
        }
    };

    useEffect(() => {
        if (isAuthenticated) {
            // Instant offline-safe profile hydration before network call completes
            const storedUserId = localStorage.getItem('userId') || sessionStorage.getItem('userId');
            const cachedProfile = loadCachedProfile(storedUserId);
            if (cachedProfile) {
                setCurrentUser(cachedProfile);
            }

            getMyProfile()
                .then(data => {
                    if(data && 'id' in data) setCurrentUser(data as MyProfile);
                })
                .catch(err => console.error("Failed to load profile", err));

            // Hydrate all section stores from MySQL (SMS, GSC, Marketing Strategy, Commission, Org Chart, Activities, Tickets, Prefs, Leasing, Documents/Contracts)
            void hydrateAllAppStoresFromMysql();

            // 1. Send initial pulse on app open / auth
            sendLiveHeartbeatPulse('ورود به داشبورد و باز کردن سامانه');

            // 2. Periodic Live Activity Heartbeat every 10 minutes
            const TEN_MINUTES_MS = 10 * 60 * 1000;
            const heartbeatTimer = setInterval(() => {
                sendLiveHeartbeatPulse('پالس فعالیت زنده (هر ۱۰ دقیقه)');
            }, TEN_MINUTES_MS);

            // 3. User interaction listener (throttled to at most once every 2 minutes)
            let lastInteractionTime = Date.now();
            const handleUserActivity = () => {
                const now = Date.now();
                if (now - lastInteractionTime > 2 * 60 * 1000) {
                    lastInteractionTime = now;
                    recordUserActivity('کار با داشبورد و بخش‌های سامانه');
                }
            };

            const handleVisibilityChange = () => {
                if (document.visibilityState === 'visible') {
                    recordUserActivity('بازگشت به تب داشبورد');
                }
            };

            window.addEventListener('click', handleUserActivity, { passive: true });
            window.addEventListener('keydown', handleUserActivity, { passive: true });
            window.addEventListener('touchstart', handleUserActivity, { passive: true });
            document.addEventListener('visibilitychange', handleVisibilityChange);

            return () => {
                clearInterval(heartbeatTimer);
                window.removeEventListener('click', handleUserActivity);
                window.removeEventListener('keydown', handleUserActivity);
                window.removeEventListener('touchstart', handleUserActivity);
                document.removeEventListener('visibilitychange', handleVisibilityChange);
            };
        } else {
            setCurrentUser(null);
            resetMysqlHydrationState();
        }
    }, [isAuthenticated]);
    
    const handleLoginSuccess = async (token: string, id: number, remember: boolean) => {
        if (remember) {
            localStorage.setItem('authToken', token);
            localStorage.setItem('userId', id.toString());
        } else {
            sessionStorage.setItem('authToken', token);
            sessionStorage.setItem('userId', id.toString());
        }
        setIsAuthenticated(true);
        setShowLoginView(false);
        setShowPublicWebsite(false);
    };

    const handleLogout = () => {
        localStorage.removeItem('authToken');
        localStorage.removeItem('userId');
        sessionStorage.removeItem('authToken');
        sessionStorage.removeItem('userId');
        clearCachedProfile();
        setIsAuthenticated(false);
        setShowLoginView(false);
        setShowPublicWebsite(false);
        setCurrentUser(null);
        setActiveView('home');
    };

    const VIEW_PERMISSION_MAP: Partial<Record<ActiveView, string | string[]>> = {
        users: 'users',
        'notification-center': 'notification-center',
        'social-dashboard': 'notification-center',
        poll: 'poll',
        conditions: 'conditions',
        cars: 'cars',
        'used-cars': 'used-cars',
        'car-prices': 'prices',
        'car-orders': 'orders',
        'bank-letter': 'bank-letter',
        leasing: 'bank-letter',
        commission: 'commission',
        announcements: 'announcements',
        'marketing-planning': 'advertising-report',
        'advertising-report': 'advertising-report',
        'advertising-campaigns': 'advertising-report',
        'advertising-sms-campaigns': 'advertising-report',
        'advertising-gsc': 'advertising-report',
        'advertising-writer': 'advertising-report',
        'advertising-titles': 'advertising-report',
        'advertising-hooks': 'advertising-report',
        'advertising-ctas': 'advertising-report',
        'advertising-contact': 'advertising-report',
        collaboration: 'collaboration',
        'collaboration-cars': 'collaboration-cars',
        'vehicle-exit': 'vehicle-exit',
        'zero-car-delivery': 'zero-car-delivery',
        inventory: 'inventory',
        'storage-center': 'storage-center',
        attendance: 'attendance',
        requests: ['leave-requests', 'overtime', 'salary-advance'],
        'org-chart': 'org-chart',
        'activity-management': 'activity-management',
        'corrective-actions': 'corrective-actions',
        'meeting-minutes': 'meeting-minutes',
        'anonymous-feedback': 'anonymous-feedback',
        reports: 'reports',
        'staff-analytics': 'reports',
        'operator-scores': 'reports',
        'access-control': 'access-control',
        'mcp-server': 'settings',
        'executive-ai': 'settings',
        'wordpress-manager': 'settings',
        settings: 'settings',
    };

    const ADMIN_ONLY_VIEWS: ActiveView[] = ['access-control', 'settings', 'mcp-server', 'executive-ai', 'wordpress-manager', 'advertising-campaigns'];

    const isFullAccessUser = useMemo(() => {
        if (!currentUser) return false;
        return (
            currentUser.isAdmin === 1 ||
            (typeof currentUser.userLevel === 'number' && currentUser.userLevel >= 10) ||
            currentUser.permission_level === 0
        );
    }, [currentUser]);

    const canAccessView = (view: ActiveView): boolean => {
        if (view === 'home' || view === 'my-profile' || view === 'about' || view === 'ai-assistant' || view === 'counter-rotation' || view === 'staff-duties') {
            return true;
        }
        if (view === 'executive-ai' || view === 'mcp-server' || view === 'wordpress-manager') return isFullAccessUser;
        if (isFullAccessUser) return true;
        const userPerms = Array.isArray(currentUser?.permissions) ? currentUser!.permissions! : [];
        if (userPerms.length > 0) {
            const required = VIEW_PERMISSION_MAP[view];
            if (!required) return true;
            const modules = Array.isArray(required) ? required : [required];
            return userPerms.some((p) => modules.includes(p.module) && Array.isArray(p.actions) && p.actions.includes('view'));
        }
        return !ADMIN_ONLY_VIEWS.includes(view);
    };

    const handleNavigate = (view: ActiveView) => {
        if (!canAccessView(view)) {
            setActiveView('home');
            setIsMoreMenuOpen(false);
            return;
        }
        setActiveView(view);
        setIsMoreMenuOpen(false);
        setMobileMenuSearch('');
        recordUserActivity(`مشاهده صفحه ${view}`);
    };

    const handleNavigateToLeads = (carModel: string) => {
        if (!canAccessView('users')) return;
        setUserPageInitialFilters({ carModel });
        setActiveView('users');
    };

    const toggleTheme = () => {
        if (isDarkMode) {
            document.documentElement.classList.remove('dark');
            localStorage.theme = 'light';
            setIsDarkMode(false);
        } else {
            document.documentElement.classList.add('dark');
            localStorage.theme = 'dark';
            setIsDarkMode(true);
        }
    };

    // Highly styled grouped menu categories (single source of truth for BOTH desktop sidebar and mobile drawer)
    const menuGroups = [
        {
            id: 'home-group',
            label: 'پیشخوان و دستیار هوشمند',
            isCollapsible: false,
            items: [
                { view: 'home' as ActiveView, label: 'پیشخوان اصلی', icon: <HomeIcon className="w-5 h-5" /> },
                ...(isFullAccessUser ? [
                    { view: 'executive-ai' as ActiveView, label: 'دستیار مدیر ارشد', icon: <Sparkles className="w-5 h-5 text-sky-500" /> },
                ] : []),
                { view: 'ai-assistant' as ActiveView, label: 'چت هوشمند با مشتری', icon: <Bot className="w-5 h-5 text-indigo-500" /> },
            ]
        },
        {
            id: 'sales',
            label: 'چرخه فروش',
            isCollapsible: true,
            icon: <ClipboardListIcon className="w-5 h-5" />,
            items: [
                { view: 'users' as ActiveView, label: 'مدیریت مشتریان (CRM)', icon: <UsersIcon className="w-5 h-5" /> },
                { view: 'car-prices' as ActiveView, label: 'قیمت روز خودروها', icon: <PriceIcon className="w-5 h-5" /> },
                { view: 'conditions' as ActiveView, label: 'بخشنامه‌ها فروش', icon: <ConditionsIcon className="w-5 h-5" /> },
                { view: 'inventory' as ActiveView, label: 'لیست موجودی', icon: <Boxes className="w-5 h-5 text-indigo-500" /> },
                { view: 'announcements' as ActiveView, label: 'اطلاعیه‌های داخلی', icon: <SpeakerphoneIcon className="w-5 h-5 text-indigo-400" /> },
                { view: 'car-orders' as ActiveView, label: 'ثبت سفارش فروش', icon: <ClipboardListIcon className="w-5 h-5" /> },
                { view: 'zero-car-delivery' as ActiveView, label: 'ورود و خروج خودروها', icon: <TruckIcon className="w-5 h-5" /> },
                { view: 'bank-letter' as ActiveView, label: 'اسناد و قراردادها', icon: <Landmark className="w-5 h-5 text-amber-500" /> },
                { view: 'leasing' as ActiveView, label: 'بخش لیزینگ (واسپاری)', icon: <FileSpreadsheet className="w-5 h-5 text-rose-500" /> },
                { view: 'cars' as ActiveView, label: 'کاتالوگ خودروها', icon: <CarIcon className="w-5 h-5" /> },
                { view: 'collaboration' as ActiveView, label: 'نمایشگاه‌های همکار', icon: <Store className="w-5 h-5 text-rose-500" /> },
                { view: 'collaboration-cars' as ActiveView, label: 'موجودی همکار', icon: <Car className="w-5 h-5 text-indigo-400" /> },
            ]
        },
        {
            id: 'hr',
            label: 'امور اداری و هماهنگی',
            isCollapsible: true,
            icon: <CalendarIcon className="w-5 h-5" />,
            items: [
                { view: 'org-chart' as ActiveView, label: 'چارت سازمانی', icon: <Network className="w-5 h-5 text-sky-500" /> },
                { view: 'activity-management' as ActiveView, label: 'مدیریت و ثبت فعالیت‌ها', icon: <ClipboardCheck className="w-5 h-5 text-emerald-500" /> },
                { view: 'counter-rotation' as ActiveView, label: 'نوبت‌دهی کانتر حضوری', icon: <Shuffle className="w-5 h-5 text-emerald-600" /> },
                { view: 'staff-duties' as ActiveView, label: 'شرح وظایف و یادآوری روزانه', icon: <ClipboardCheck className="w-5 h-5 text-teal-500" /> },
                { view: 'requests' as ActiveView, label: 'درخواست‌ها', icon: <FileText className="w-5 h-5 text-amber-500" /> },
                { view: 'attendance' as ActiveView, label: 'حضور و غیاب', icon: <Clock className="w-5 h-5 text-emerald-500 font-bold" /> },
                { view: 'storage-center' as ActiveView, label: 'انبارداری', icon: <Boxes className="w-5 h-5 text-indigo-500" /> },
                { view: 'corrective-actions' as ActiveView, label: 'اقدامات اصلاحی', icon: <ClipboardCheckIcon className="w-5 h-5" /> },
                { view: 'meeting-minutes' as ActiveView, label: 'صورت‌جلسات اداری', icon: <CalendarIcon className="w-5 h-5" /> },
                { view: 'anonymous-feedback' as ActiveView, label: 'صندوق انتقادات', icon: <SpeakerphoneIcon className="w-5 h-5" /> },
            ]
        },
        {
            id: 'advertising-group',
            label: 'تبلیغات و بازاریابی',
            isCollapsible: true,
            icon: <SpeakerphoneIcon className="w-5 h-5" />,
            items: [
                { view: 'marketing-planning' as ActiveView, label: 'برنامه فروش، محتوا و کانال‌ها', icon: <Compass className="w-5 h-5 text-indigo-500" /> },
                { view: 'social-dashboard' as ActiveView, label: 'داشبورد سوشال مدیا', icon: <MessageSquare className="w-5 h-5 text-sky-500" /> },
                { view: 'notification-center' as ActiveView, label: 'پیام‌رسان هوشمند', icon: <ChatAltIcon className="w-5 h-5" /> },
                { view: 'advertising-report' as ActiveView, label: 'گزارش عملکرد تبلیغات', icon: <FileText className="w-5 h-5 text-indigo-500" /> },
                ...(canAccessView('advertising-campaigns') ? [
                    { view: 'advertising-campaigns' as ActiveView, label: 'آنالیز کمپین‌ها', icon: <RocketIcon className="w-5 h-5 text-emerald-500" /> }
                ] : []),
                { view: 'advertising-sms-campaigns' as ActiveView, label: 'گزارش کمپین‌های پیامکی', icon: <MessageSquare className="w-5 h-5 text-indigo-500" /> },
                { view: 'advertising-gsc' as ActiveView, label: 'آمار بازدید گوگل سرچ کنسول', icon: <Globe className="w-5 h-5 text-emerald-500" /> },
                { view: 'advertising-writer' as ActiveView, label: 'تبلیغ نویس', icon: <Sparkles className="w-5 h-5 text-indigo-500" /> },
                { view: 'advertising-titles' as ActiveView, label: 'title ساز', icon: <Layers className="w-5 h-5 text-purple-500" /> },
                { view: 'advertising-hooks' as ActiveView, label: 'hook ساز', icon: <Sparkles className="w-5 h-5 text-amber-500" /> },
                { view: 'advertising-ctas' as ActiveView, label: 'CTA ساز', icon: <RocketIcon className="w-5 h-5 text-pink-500" /> },
                { view: 'advertising-contact' as ActiveView, label: 'contact ساز', icon: <Phone className="w-5 h-5 text-cyan-500" /> }
            ]
        },
        {
            id: 'ops',
            label: 'چرخه تحویل',
            isCollapsible: true,
            icon: <CarIcon className="w-5 h-5" />,
            items: [
                { view: 'zero-car-delivery' as ActiveView, label: 'ورود و خروج خودروها', icon: <TruckIcon className="w-5 h-5" /> },
                { view: 'used-cars' as ActiveView, label: 'کارشناسی خودرو کارکرده', icon: <ClipboardListIcon className="w-5 h-5" /> },
                { view: 'vehicle-exit' as ActiveView, label: 'خروج نهایی خودرو', icon: <ExitFormIcon className="w-5 h-5" /> },
            ]
        },
        {
            id: 'stats',
            label: 'آمار و امور مالی',
            isCollapsible: true,
            icon: <ChartBarIcon className="w-5 h-5" />,
            items: [
                { view: 'reports' as ActiveView, label: 'گزارشات و نمودارها', icon: <ChartBarIcon className="w-5 h-5" /> },
                { view: 'staff-analytics' as ActiveView, label: 'رصد عملکرد پرسنل', icon: <UserCheck className="w-5 h-5 text-sky-600" /> },
                { view: 'operator-scores' as ActiveView, label: 'آمار پاسخگویی اپراتورها', icon: <Phone className="w-5 h-5 text-sky-500" /> },
                { view: 'commission' as ActiveView, label: 'کمسیون و پاداش', icon: <CalculatorIcon className="w-5 h-5" /> },
                { view: 'poll' as ActiveView, label: 'نظرسنجی مشتریان', icon: <PollIcon className="w-5 h-5" /> },
            ]
        },
        {
            id: 'system',
            label: 'تنظیمات و دسترسی',
            isCollapsible: true,
            icon: <SettingsIcon className="w-5 h-5" />,
            items: [
                { view: 'my-profile' as ActiveView, label: 'پروفایل کاربری من', icon: <UserIcon className="w-5 h-5" /> },
                { view: 'about' as ActiveView, label: 'درباره و سوابق تغییرات', icon: <Info className="w-5 h-5 text-indigo-500" /> },
                ...(isFullAccessUser || canAccessView('access-control') ? [
                    { view: 'access-control' as ActiveView, label: 'مدیریت دسترسی کاربران', icon: <SecurityIcon className="w-5 h-5" /> },
                ] : []),
                ...(isFullAccessUser || canAccessView('settings') ? [
                    { view: 'settings' as ActiveView, label: 'تنظیمات عمومی سیستم', icon: <SettingsIcon className="w-5 h-5" /> },
                ] : []),
                ...(isFullAccessUser ? [
                    { view: 'mcp-server' as ActiveView, label: 'سرور MCP (اتصال ایجنت‌ها)', icon: <Plug className="w-5 h-5 text-sky-500" /> },
                    { view: 'wordpress-manager' as ActiveView, label: 'مدیریت سایت وردپرس', icon: <Globe className="w-5 h-5 text-emerald-500" /> },
                ] : [])
            ]
        },
    ];

    // Filter menu groups and items based on hiddenMenuItems and user permissions
    const visibleMenuGroups = useMemo(() => {
        return menuGroups
            .filter(group => {
                const hasMandatory = group.items.some(i => MANDATORY_MENU_ITEMS.includes(i.view));
                if (hasMandatory) return true;
                return !hiddenMenuItems.includes(group.id);
            })
            .map(group => ({
                ...group,
                items: group.items.filter(item => {
                    if (!canAccessView(item.view)) return false;
                    if (MANDATORY_MENU_ITEMS.includes(item.view)) return true;
                    return !hiddenMenuItems.includes(item.view);
                })
            }))
            .filter(group => group.items.length > 0);
    }, [menuGroups, hiddenMenuItems, currentUser, isFullAccessUser]);

    const filteredMobileMenuGroups = useMemo(() => {
        const q = mobileMenuSearch.trim().toLowerCase();
        if (!q) return visibleMenuGroups;
        return visibleMenuGroups
            .map(group => ({
                ...group,
                items: group.items.filter(
                    item =>
                        item.label.toLowerCase().includes(q) ||
                        group.label.toLowerCase().includes(q) ||
                        item.view.toLowerCase().includes(q)
                )
            }))
            .filter(group => group.items.length > 0);
    }, [visibleMenuGroups, mobileMenuSearch]);

    const handleExitSurvey = () => {
        setSurveyToken(null);
        try {
            const url = new URL(window.location.href);
            url.searchParams.delete('s');
            url.searchParams.delete('survey');
            const cleanPath = /^\/s\/[a-zA-Z0-9._-]+\/?$/.test(url.pathname) ? '/' : url.pathname;
            window.history.replaceState({}, '', cleanPath + url.search + url.hash);
        } catch {
            // Ignore history errors
        }
    };

    if (surveyToken) {
        return (
            <PublicSurveyPage
                token={surveyToken}
                isDarkMode={isDarkMode}
                onToggleTheme={toggleTheme}
                onGoHome={handleExitSurvey}
            />
        );
    }

    if (isLoading) {
        return (
            <div className="flex h-screen justify-center items-center bg-slate-100 dark:bg-slate-900">
                <Spinner />
            </div>
        );
    }

    if (!isAuthenticated) {
        if (showLoginView) {
            return (
                <LoginPage
                    onLoginSuccess={handleLoginSuccess}
                    onBackToHome={() => setShowLoginView(false)}
                />
            );
        }
        return (
            <PublicWebsitePage
                onOpenLogin={() => setShowLoginView(true)}
                isDarkMode={isDarkMode}
                onToggleTheme={toggleTheme}
            />
        );
    }

    if (showPublicWebsite) {
        return (
            <PublicWebsitePage
                onOpenLogin={() => setShowPublicWebsite(false)}
                isAuthenticated={true}
                onBackToDashboard={() => setShowPublicWebsite(false)}
                isDarkMode={isDarkMode}
                onToggleTheme={toggleTheme}
            />
        );
    }

    return (
        <div className="flex h-screen bg-[#F2F4F7] dark:bg-[#0f172a] font-vazir text-right overflow-hidden">
            {/* Sidebar */}
            <aside className="hidden lg:flex flex-col w-72 shrink-0 bg-[#F2F4F7] dark:bg-[#0f172a] border-l border-slate-200 dark:border-slate-800 p-4 overflow-y-auto">
                {/* Sidebar Top: Circle Icon Button to trigger Data Refresh Modal */}
                <div className="mb-6 mt-2 px-1">
                    <button
                        type="button"
                        onClick={() => setIsDataRefreshModalOpen(true)}
                        className="w-full flex items-center gap-3 p-2.5 rounded-2xl bg-white dark:bg-slate-850 border border-slate-200/80 dark:border-slate-800 hover:border-sky-300 dark:hover:border-sky-700 hover:shadow-md transition-all group text-right cursor-pointer"
                        title="تنظیمات بروزرسانی داده‌ها"
                    >
                        <div className="relative flex items-center justify-center w-11 h-11 rounded-full bg-gradient-to-tr from-sky-500 to-indigo-600 text-white shadow-md shadow-sky-500/20 group-hover:scale-105 transition-transform flex-shrink-0">
                            <RefreshCw className={`w-5 h-5 text-white ${isRefreshing ? 'animate-spin' : 'group-hover:rotate-180 transition-transform duration-500'}`} />
                            {hasOfflineOrCacheAlert ? (
                                <span className="absolute -top-0.5 -right-0.5 flex h-3.5 w-3.5" title="آفلاین یا نمایش اطلاعات از کش محلی">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                                    <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-amber-500 border-2 border-white dark:border-slate-900"></span>
                                </span>
                            ) : refreshInterval > 0 ? (
                                <span className="absolute -top-0.5 -right-0.5 flex h-3.5 w-3.5">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                    <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-white dark:border-slate-900"></span>
                                </span>
                            ) : null}
                        </div>
                        <div className="overflow-hidden">
                            <h1 className="text-xs font-black text-slate-800 dark:text-white leading-tight group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                                آتولید
                            </h1>
                            <p className={`text-[10px] font-bold mt-0.5 truncate ${hasOfflineOrCacheAlert ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'}`}>
                                {offlineStatus.isBrowserOffline
                                    ? 'آفلاین (کش محلی)'
                                    : offlineStatus.usingCache
                                    ? 'نمایش از کش محلی'
                                    : refreshInterval > 0
                                    ? `خودکار: ${formatRemainingTime(countdown)}`
                                    : 'پیشخوان یکپارچه مدیریت خودرو'}
                            </p>
                        </div>
                    </button>
                </div>

                <nav className="flex-1 space-y-1 pr-1">
                    {visibleMenuGroups.map((group) => {
                        if (group.items.length === 0) return null;


                        const isOpen = Boolean(openCategories[group.id]);
                        const hasActiveChild = group.items.some(child => child.view === activeView);

                        return (
                            <div key={group.id} className="space-y-1">
                                {group.isCollapsible ? (
                                    <button
                                        onClick={() => toggleCategory(group.id)}
                                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition-all text-right mt-3 ${
                                            hasActiveChild 
                                            ? 'text-slate-800 dark:text-white font-bold' 
                                            : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/50'
                                        }`}
                                    >
                                        <div className="flex items-center space-x-2 space-x-reverse">
                                            <span className={hasActiveChild ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400 dark:text-slate-500'}>
                                                {group.icon}
                                            </span>
                                            <span className="text-xs font-black tracking-wider">{group.label}</span>
                                        </div>
                                        <svg className={`w-3.5 h-3.5 transform transition-transform duration-200 text-slate-400 ${isOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                                        </svg>
                                    </button>
                                ) : (
                                    <div className="text-[10px] font-bold text-slate-400 px-3 pt-3 pb-1 mt-2">
                                        {group.label}
                                    </div>
                                )}

                                {(!group.isCollapsible || isOpen) && (
                                    <div className={group.isCollapsible ? "mr-3 pr-3 border-r border-slate-200 dark:border-slate-800 space-y-1" : "space-y-1"}>
                                        {group.items.map((item) => (
                                            <MenuItem 
                                                key={item.view}
                                                label={item.label} 
                                                icon={item.icon} 
                                                isActive={activeView === item.view} 
                                                onClick={() => handleNavigate(item.view)}
                                            />
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </nav>

                <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-700">
                    <button
                        type="button"
                        onClick={() => setShowPublicWebsite(true)}
                        className="w-full flex items-center space-x-3 space-x-reverse px-4 py-3 text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/20 rounded-xl transition-all mb-2 font-bold"
                    >
                        <Globe className="w-5 h-5" />
                        <span>مشاهده وب‌سایت</span>
                    </button>
                    <button 
                        onClick={toggleTheme}
                        className="w-full flex items-center space-x-3 space-x-reverse px-4 py-3 text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800 rounded-xl transition-all mb-2"
                    >
                        {isDarkMode ? <SunIcon className="w-5 h-5" /> : <MoonIcon className="w-5 h-5" />}
                        <span>{isDarkMode ? 'حالت روز' : 'حالت شب'}</span>
                    </button>
                    <button
                        onClick={handleLogout}
                        className="w-full flex items-center space-x-3 space-x-reverse px-4 py-3 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-xl transition-all"
                    >
                        <LogoutIcon className="w-5 h-5" />
                        <span>خروج</span>
                    </button>
                </div>
            </aside>

            {/* Mobile Header & Bottom Nav */}
            <div className="lg:hidden fixed bottom-0 left-0 right-0 bg-white/95 dark:bg-slate-800/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-700 z-50 px-2 py-1.5 flex justify-around items-center shadow-2xl pb-safe">
                <button onClick={() => handleNavigate('home')} className={`flex flex-col items-center px-2 py-1.5 rounded-xl transition-colors ${activeView === 'home' ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'}`}>
                    <HomeIcon className="w-5 h-5" />
                    <span className="text-[10px] mt-1 font-bold">خانه</span>
                </button>
                {isFullAccessUser && (
                    <button onClick={() => handleNavigate('executive-ai')} className={`flex flex-col items-center px-2 py-1.5 rounded-xl transition-colors ${activeView === 'executive-ai' ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'}`}>
                        <Sparkles className="w-5 h-5" />
                        <span className="text-[10px] mt-1 font-bold">دستیار</span>
                    </button>
                )}
                {canAccessView('car-orders') && !hiddenMenuItems.includes('car-orders') && (
                    <button onClick={() => handleNavigate('car-orders')} className={`flex flex-col items-center px-2 py-1.5 rounded-xl transition-colors ${activeView === 'car-orders' ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'}`}>
                        <ClipboardListIcon className="w-5 h-5" />
                        <span className="text-[10px] mt-1 font-bold">سفارشات</span>
                    </button>
                )}
                {canAccessView('users') && !hiddenMenuItems.includes('users') && (
                    <button onClick={() => handleNavigate('users')} className={`flex flex-col items-center px-2 py-1.5 rounded-xl transition-colors ${activeView === 'users' ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'}`}>
                        <UsersIcon className="w-5 h-5" />
                        <span className="text-[10px] mt-1 font-bold">CRM</span>
                    </button>
                )}
                <button onClick={() => setIsMoreMenuOpen(true)} className={`flex flex-col items-center px-2 py-1.5 rounded-xl transition-colors ${isMoreMenuOpen ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'}`}>
                    <MoreIcon className="w-5 h-5" />
                    <span className="text-[10px] mt-1 font-bold">همه منوها</span>
                </button>
            </div>

            {/* Mobile More Menu Drawer (Single Source of Truth: visibleMenuGroups) */}
            {isMoreMenuOpen && (
                <div
                    className="lg:hidden fixed inset-0 bg-slate-900/70 z-50 backdrop-blur-xs animate-fade-in"
                    onClick={() => {
                        setIsMoreMenuOpen(false);
                        setMobileMenuSearch('');
                    }}
                >
                    <div
                        className="absolute bottom-0 left-0 right-0 bg-white dark:bg-slate-900 rounded-t-3xl max-h-[88dvh] flex flex-col shadow-2xl"
                        onClick={e => e.stopPropagation()}
                    >
                        {/* Sticky Drawer Header */}
                        <div className="shrink-0 px-4 pt-3 pb-3 border-b border-slate-100 dark:border-slate-800 space-y-3">
                            <div className="flex justify-center">
                                <div className="w-12 h-1 bg-slate-200 dark:bg-slate-700 rounded-full"></div>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                        همه منوهای سامانه
                                    </h3>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                        دسترسی کامل و یکپارچه به تمامی بخش‌های مجاز
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsMoreMenuOpen(false);
                                        setMobileMenuSearch('');
                                    }}
                                    className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                                    aria-label="بستن منو"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                            <div className="relative">
                                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={mobileMenuSearch}
                                    onChange={(e) => setMobileMenuSearch(e.target.value)}
                                    placeholder="جستجو در منوها (مثال: وردپرس، کانتر، انبار، دستیار...)"
                                    className="w-full pr-9 pl-9 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
                                />
                                {mobileMenuSearch && (
                                    <button
                                        type="button"
                                        onClick={() => setMobileMenuSearch('')}
                                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Scrollable Categorized Menu List */}
                        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-5">
                            {!mobileMenuSearch && (
                                <AutoRefreshWidget
                                    refreshInterval={refreshInterval}
                                    onSetInterval={handleSetRefreshInterval}
                                    onManualRefresh={triggerManualRefresh}
                                    isRefreshing={isRefreshing}
                                    countdown={countdown}
                                    variant="sidebar"
                                />
                            )}

                            {filteredMobileMenuGroups.length === 0 ? (
                                <div className="text-center py-10 text-xs text-slate-400">
                                    منویی با عبارت «{mobileMenuSearch}» پیدا نشد.
                                </div>
                            ) : (
                                filteredMobileMenuGroups.map(group => (
                                    <div key={group.id} className="space-y-2">
                                        <div className="flex items-center justify-between px-1">
                                            <span className="text-[11px] font-black text-slate-500 dark:text-slate-400">
                                                {group.label}
                                            </span>
                                            <span className="text-[10px] text-slate-400 tabular-nums">
                                                {group.items.length}
                                            </span>
                                        </div>
                                        <div className="grid grid-cols-3 gap-2">
                                            {group.items.map(item => {
                                                const isItemActive = activeView === item.view;
                                                return (
                                                    <button
                                                        key={`${group.id}-${item.view}`}
                                                        type="button"
                                                        onClick={() => handleNavigate(item.view)}
                                                        className={`flex flex-col items-center justify-start p-2.5 rounded-2xl border transition-colors ${
                                                            isItemActive
                                                                ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300'
                                                                : 'bg-slate-50/70 dark:bg-slate-800/50 border-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                                                        }`}
                                                    >
                                                        <div className={`p-2 rounded-xl mb-1.5 ${
                                                            isItemActive
                                                                ? 'bg-sky-600 text-white'
                                                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 shadow-xs'
                                                        }`}>
                                                            {item.icon}
                                                        </div>
                                                        <span className="text-[11px] font-bold text-center leading-tight line-clamp-2">
                                                            {item.label}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Sticky Quick Actions Footer */}
                        <div className="shrink-0 px-4 py-3 pb-safe border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 grid grid-cols-3 gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    setIsMoreMenuOpen(false);
                                    setMobileMenuSearch('');
                                    setShowPublicWebsite(true);
                                }}
                                className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-sky-600 dark:text-sky-400"
                            >
                                <Globe className="w-4 h-4" />
                                <span>وب‌سایت</span>
                            </button>
                            <button
                                type="button"
                                onClick={toggleTheme}
                                className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                            >
                                {isDarkMode ? <SunIcon className="w-4 h-4" /> : <MoonIcon className="w-4 h-4" />}
                                <span>{isDarkMode ? 'روز' : 'شب'}</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleLogout}
                                className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200/70 dark:border-red-800/50 text-xs font-bold text-red-600 dark:text-red-400"
                            >
                                <LogoutIcon className="w-4 h-4" />
                                <span>خروج</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Mobile Header (Top Bar) */}
            <div className="lg:hidden fixed top-0 left-0 right-0 h-16 bg-white dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-4 z-40 backdrop-blur-md pt-safe">
                <div className="flex items-center gap-2">
                    <img src="/vite.svg" alt="Logo" className="w-7 h-7" />
                    <span className="font-black text-lg text-slate-800 dark:text-white">AutoLead</span>
                </div>
                <div className="flex items-center gap-2">
                    <AutoRefreshWidget
                        refreshInterval={refreshInterval}
                        onSetInterval={handleSetRefreshInterval}
                        onManualRefresh={triggerManualRefresh}
                        isRefreshing={isRefreshing}
                        countdown={countdown}
                        variant="compact-header"
                        hasOfflineAlert={hasOfflineOrCacheAlert}
                    />
                    <button onClick={() => setActiveView('my-profile')} className="p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                        <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 font-bold text-xs">
                            {currentUser?.username?.substring(0, 2).toUpperCase() || <UserIcon className="w-4 h-4"/>}
                        </div>
                    </button>
                </div>
            </div>

            {/* Main Content Area */}
            <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden pt-16 lg:pt-0 pb-20 lg:pb-0">
                {!canAccessView(activeView) ? (
                    <div className="flex flex-col items-center justify-center min-h-[60vh] p-6 text-center">
                        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 mb-4">
                            <SecurityIcon className="w-10 h-10" />
                        </div>
                        <h2 className="text-xl font-black text-slate-800 dark:text-white mb-2">عدم دسترسی به این بخش</h2>
                        <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">سطح دسترسی کاربری شما مجاز به مشاهده این صفحه نیست.</p>
                        <button
                            onClick={() => handleNavigate('home')}
                            className="px-5 py-2.5 rounded-xl bg-sky-600 text-white font-bold text-sm hover:bg-sky-700 transition-colors"
                        >
                            بازگشت به داشبورد
                        </button>
                    </div>
                ) : (
                <>
                {activeView === 'home' && <HomePage onNavigate={handleNavigate} loggedInUser={currentUser} />}
                {activeView === 'executive-ai' && isFullAccessUser && <ExecutiveAiPage loggedInUser={currentUser} />}
                {activeView === 'ai-assistant' && <AiAssistantPage loggedInUser={currentUser} />}
                {activeView === 'announcements' && <AnnouncementsHubPage loggedInUser={currentUser} />}
                {activeView === 'conditions' && <ConditionsPage loggedInUser={currentUser} />}
                {activeView === 'inventory' && <InventoryPage loggedInUser={currentUser} />}
                {activeView === 'users' && (
                    <UsersPage 
                        initialFilters={userPageInitialFilters} 
                        onFiltersCleared={() => setUserPageInitialFilters({})} 
                        loggedInUser={currentUser}
                    />
                )}
                {activeView === 'cars' && (
                    <CarsPage 
                        onNavigateToLeads={handleNavigateToLeads} 
                        initialFilters={carPageInitialFilters}
                        onFiltersCleared={() => setCarPageInitialFilters({})}
                    />
                )}
                {activeView === 'car-prices' && <CarPricesPage />}
                {activeView === 'vehicle-exit' && <VehicleExitPage />}
                {activeView === 'access-control' && (
                    <AccessControlPage onNavigateToOrgChart={() => handleNavigate('org-chart')} />
                )}
                {activeView === 'poll' && <PollPage />}
                {activeView === 'reports' && <ReportsPage loggedInUser={currentUser} />}
                {activeView === 'staff-analytics' && <StaffAnalyticsPage />}
                {activeView === 'counter-rotation' && <CounterRotationPage loggedInUser={currentUser} />}
                {activeView === 'staff-duties' && <StaffDutiesPage loggedInUser={currentUser} />}
                {activeView === 'operator-scores' && <OperatorCallScoresPage />}
                {activeView === 'settings' && <SettingsPage />}
                {activeView === 'mcp-server' && isFullAccessUser && <McpCenterPage />}
                {activeView === 'wordpress-manager' && isFullAccessUser && <WordpressManagerPage loggedInUser={currentUser} />}

                {activeView === 'commission' && <CommissionPage loggedInUser={currentUser} />}
                {activeView === 'corrective-actions' && <CorrectiveActionsPage />}
                {activeView === 'meeting-minutes' && <MeetingMinutesPage />}
                {activeView === 'attendance' && (
                    <AttendancePage isAdmin={isFullAccessUser} loggedInUser={currentUser} />
                )}
                {activeView === 'requests' && <RequestsHubPage />}
                {activeView === 'anonymous-feedback' && <AnonymousFeedbackPage />}
                {activeView === 'zero-car-delivery' && <ZeroCarDeliveryPage />}
                {activeView === 'my-profile' && <MyProfilePage />}
                {activeView === 'social-dashboard' && <SocialMediaDashboardPage isAdmin={isFullAccessUser} loggedInUser={currentUser} />}
                {activeView === 'notification-center' && <NotificationCenterPage isAdmin={isFullAccessUser} loggedInUser={currentUser} />}
                {activeView === 'used-cars' && <UsedCarPage />}
                {activeView === 'marketing-planning' && (
                    <MarketingStrategyPage
                        loggedInUser={currentUser}
                        onNavigate={(page) => handleNavigate(page as ActiveView)}
                    />
                )}
                {activeView === 'advertising-report' && <MarketingReportManager loggedInUser={currentUser} />}
                {activeView === 'advertising-writer' && <AdvertisingPage loggedInUser={currentUser} initialTab="writer" />}
                {activeView === 'advertising-campaigns' && <AdvertisingPage loggedInUser={currentUser} initialTab="campaigns" />}
                {activeView === 'advertising-sms-campaigns' && <AdvertisingPage loggedInUser={currentUser} initialTab="smsCampaigns" />}
                {activeView === 'advertising-gsc' && <AdvertisingPage loggedInUser={currentUser} initialTab="gsc" />}
                {activeView === 'advertising-titles' && <AdvertisingPage loggedInUser={currentUser} initialTab="titles" />}
                {activeView === 'advertising-hooks' && <AdvertisingPage loggedInUser={currentUser} initialTab="hooks" />}
                {activeView === 'advertising-ctas' && <AdvertisingPage loggedInUser={currentUser} initialTab="ctas" />}
                {activeView === 'advertising-contact' && <AdvertisingPage loggedInUser={currentUser} initialTab="contact" />}
                {activeView === 'car-orders' && <CarOrderPage isAdmin={isFullAccessUser} loggedInUser={currentUser} />}
                {activeView === 'bank-letter' && <BankLetterPage isAdmin={isFullAccessUser} loggedInUser={currentUser} />}
                {activeView === 'leasing' && <LeasingPage isAdmin={isFullAccessUser} loggedInUser={currentUser} />}
                {activeView === 'collaboration' && <CollabShowroomsPage loggedInUser={currentUser} />}
                {activeView === 'collaboration-cars' && <CollabCarsPage />}
                {activeView === 'storage-center' && <StorageCenterPage />}
                {activeView === 'org-chart' && (
                    <OrgChartPage
                        loggedInUser={currentUser}
                        onNavigateToActivity={() => handleNavigate('activity-management')}
                        onNavigateToAccessControl={() => handleNavigate('access-control')}
                    />
                )}
                {activeView === 'activity-management' && (
                    <ActivityManagementPage
                        loggedInUser={currentUser}
                        onNavigateToOrgChart={() => handleNavigate('org-chart')}
                    />
                )}
                {activeView === 'about' && <AboutPage />}
                </>
                )}
            </main>

            {/* Data Refresh Modal */}
            {isDataRefreshModalOpen && (
                <div 
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
                    onClick={() => setIsDataRefreshModalOpen(false)}
                >
                    <div 
                        className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4 animate-in zoom-in-95 duration-200"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-sky-100 dark:bg-sky-950/80 flex items-center justify-center text-sky-600 dark:text-sky-400">
                                    <RefreshCw className={`w-5 h-5 ${isRefreshing ? 'animate-spin' : ''}`} />
                                </div>
                                <div>
                                    <h3 className="text-base font-black text-slate-800 dark:text-white">بروزرسانی داده‌ها</h3>
                                    <p className="text-xs text-slate-400">تنظیم زمان‌بندی و همگام‌سازی اطلاعات</p>
                                </div>
                            </div>
                            <button 
                                onClick={() => setIsDataRefreshModalOpen(false)}
                                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors font-bold"
                            >
                                ✕
                            </button>
                        </div>

                        <AutoRefreshWidget
                            refreshInterval={refreshInterval}
                            onSetInterval={handleSetRefreshInterval}
                            onManualRefresh={triggerManualRefresh}
                            isRefreshing={isRefreshing}
                            countdown={countdown}
                            variant="sidebar"
                        />

                        {/* Live Offline / Cache Display (moved from main workspace header) */}
                        <OfflineStatusBanner
                            onRetry={triggerManualRefresh}
                            variant="embedded"
                            externalState={offlineStatus}
                        />

                        {/* Offline Cache Status & Clear Action */}
                        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-700 dark:text-slate-200">
                                    کش دسترسی آفلاین
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 font-bold text-[11px]">
                                    {offlineCacheStats.count.toLocaleString('fa-IR')} بخش ذخیره‌شده
                                </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                                {offlineCacheStats.lastUpdatedMs
                                    ? `آخرین ذخیره محلی: ${new Date(offlineCacheStats.lastUpdatedMs).toLocaleString('fa-IR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}`
                                    : 'داده‌ها پس از هر بار دریافت از سرور به‌صورت خودکار برای حالت آفلاین ذخیره می‌شوند.'}
                            </p>
                            <button
                                type="button"
                                disabled={isClearingOfflineCache || offlineCacheStats.count === 0}
                                onClick={handleClearOfflineCache}
                                className="w-full py-2 px-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 text-rose-700 dark:text-rose-300 font-bold text-[11px] transition disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {isClearingOfflineCache ? 'در حال پاک‌سازی کش...' : 'پاک کردن کش آفلاین و دریافت مجدد'}
                            </button>
                        </div>

                        <div className="flex justify-end pt-2">
                            <button
                                onClick={() => setIsDataRefreshModalOpen(false)}
                                className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl transition-colors"
                            >
                                بستن
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default App;

import React, { useCallback, useEffect, useState } from 'react';
import type { MyProfile } from '../types';
import { fetchOmniStats, type OmniStats } from '../services/omnichannelClient';
import { UnifiedInboxTab } from '../components/social/UnifiedInboxTab';
import { ChannelsBroadcastTab } from '../components/social/ChannelsBroadcastTab';
import { WhatsAppConnectTab } from '../components/social/WhatsAppConnectTab';
import { BotAutomationTab } from '../components/social/BotAutomationTab';
import { SiteChatboxTab } from '../components/social/SiteChatboxTab';
import { WpCommentsTab } from '../components/social/WpCommentsTab';
import { WpSeoContentSuiteTab } from '../components/social/WpSeoContentSuiteTab';
import {
    Bot,
    CheckCircle2,
    Globe,
    LayoutDashboard,
    MessageSquare,
    MessageSquareText,
    Radio,
    RefreshCw,
    Smartphone,
    Sparkles,
    X,
    XCircle,
} from 'lucide-react';

interface SocialMediaDashboardPageProps {
    isAdmin?: boolean;
    loggedInUser?: MyProfile | null;
}

type SocialTab =
    | 'OVERVIEW'
    | 'INBOX'
    | 'CHANNELS'
    | 'WHATSAPP'
    | 'AUTOMATION'
    | 'CHATBOX'
    | 'COMMENTS'
    | 'WP_SUITE';

const SocialMediaDashboardPage: React.FC<SocialMediaDashboardPageProps> = ({ isAdmin = false }) => {
    const [activeTab, setActiveTab] = useState<SocialTab>('INBOX');
    const [stats, setStats] = useState<OmniStats | null>(null);
    const [loadingStats, setLoadingStats] = useState(false);
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

    const showToast = useCallback((message: string, type: 'success' | 'error') => {
        setToast({ message, type });
    }, []);

    useEffect(() => {
        if (!toast) return;
        const t = setTimeout(() => setToast(null), 4000);
        return () => clearTimeout(t);
    }, [toast]);

    const loadStats = useCallback(async () => {
        setLoadingStats(true);
        try {
            const d = await fetchOmniStats();
            setStats(d);
        } catch {
            // keep silent in header
        } finally {
            setLoadingStats(false);
        }
    }, []);

    useEffect(() => {
        void loadStats();
    }, [loadStats]);

    const totalConversations = (stats?.conversationsByChannel || []).reduce((acc, r) => acc + Number(r.total || 0), 0);
    const totalUnread = (stats?.conversationsByChannel || []).reduce((acc, r) => acc + Number(r.unread || 0), 0);
    const totalChannels = (stats?.channelsByPlatform || []).reduce((acc, r) => acc + Number(r.total || 0), 0);

    const tabs: Array<{ id: SocialTab; label: string; icon: React.ReactNode; adminOnly?: boolean }> = [
        { id: 'OVERVIEW', label: 'نمای کلی', icon: <LayoutDashboard className="w-4 h-4" /> },
        { id: 'INBOX', label: 'چت یکپارچه', icon: <MessageSquare className="w-4 h-4" /> },
        { id: 'CHANNELS', label: 'کانال‌ها و انتشار', icon: <Radio className="w-4 h-4" /> },
        { id: 'WHATSAPP', label: 'واتساپ من', icon: <Smartphone className="w-4 h-4" /> },
        { id: 'AUTOMATION', label: 'ربات و هوش مصنوعی', icon: <Bot className="w-4 h-4" /> },
        { id: 'CHATBOX', label: 'چت‌باکس سایت', icon: <Globe className="w-4 h-4" /> },
        { id: 'COMMENTS', label: 'کامنت‌های سایت', icon: <MessageSquareText className="w-4 h-4" /> },
        { id: 'WP_SUITE', label: 'سئو، سفارشات و محتوا', icon: <Sparkles className="w-4 h-4" />, adminOnly: true },
    ];

    const visibleTabs = tabs.filter((t) => !t.adminOnly || isAdmin);

    return (
        <div className="space-y-5 pb-10" dir="rtl">
            {toast && (
                <div
                    className={`fixed bottom-5 left-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-bold ${
                        toast.type === 'success'
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-rose-600 text-white border-rose-500'
                    }`}
                    role="status"
                >
                    {toast.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                    <span>{toast.message}</span>
                    <button type="button" onClick={() => setToast(null)} className="p-0.5 hover:bg-white/20 rounded">
                        <X className="w-3.5 h-3.5" />
                    </button>
                </div>
            )}

            {/* Header */}
            <header className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-5">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                            داشبورد سوشال مدیا و پیام‌رسان یکپارچه
                        </h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            مدیریت مرکزی چت‌های تلگرام، بله، واتساپ و سایت، انتشار در کانال‌ها، اتوماسیون هوش مصنوعی، کامنت‌ها و سئوی وردپرس
                        </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                        <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                            گفتگوهای باز: <strong>{totalConversations}</strong>
                        </span>
                        <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                            خوانده‌نشده: <strong className="text-sky-600">{totalUnread}</strong>
                        </span>
                        <button
                            type="button"
                            onClick={loadStats}
                            disabled={loadingStats}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700"
                            title="بروزرسانی آمار"
                        >
                            <RefreshCw className={`w-4 h-4 ${loadingStats ? 'animate-spin' : ''}`} />
                        </button>
                    </div>
                </div>

                {/* Primary Navigation Tabs */}
                <div className="flex flex-wrap gap-2 mt-5 pt-4 border-t border-slate-100 dark:border-slate-700">
                    {visibleTabs.map((tab) => {
                        const active = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border transition ${
                                    active
                                        ? 'bg-sky-600 text-white border-sky-600'
                                        : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                                }`}
                            >
                                {tab.icon}
                                <span>{tab.label}</span>
                            </button>
                        );
                    })}
                </div>
            </header>

            {/* Tab Content */}
            {activeTab === 'OVERVIEW' && (
                <div className="space-y-5">
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
                            <p className="text-xs text-slate-500">کل گفتگوهای همگام‌شده</p>
                            <p className="text-2xl font-extrabold tabular-nums mt-1 text-slate-900 dark:text-white">{totalConversations}</p>
                        </div>
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
                            <p className="text-xs text-slate-500">پیام‌های خوانده‌نشده</p>
                            <p className="text-2xl font-extrabold tabular-nums mt-1 text-sky-600">{totalUnread}</p>
                        </div>
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
                            <p className="text-xs text-slate-500">کانال‌ها و گروه‌های متصل</p>
                            <p className="text-2xl font-extrabold tabular-nums mt-1 text-slate-900 dark:text-white">{totalChannels}</p>
                        </div>
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4">
                            <p className="text-xs text-slate-500">قوانین فعال پاسخگویی</p>
                            <p className="text-2xl font-extrabold tabular-nums mt-1 text-emerald-600">{stats?.activeRules ?? 0}</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-3">
                            <h3 className="text-sm font-bold text-slate-800 dark:text-white">وضعیت اتصال کانال‌ها</h3>
                            <div className="divide-y divide-slate-100 dark:divide-slate-700 text-xs">
                                <div className="py-2.5 flex justify-between">
                                    <span>ربات تلگرام</span>
                                    <span className={stats?.status.telegramConfigured ? 'text-emerald-600 font-bold' : 'text-slate-400'}>
                                        {stats?.status.telegramConfigured ? 'متصل' : 'نیاز به تنظیم'}
                                    </span>
                                </div>
                                <div className="py-2.5 flex justify-between">
                                    <span>پروکسی تلگرام</span>
                                    <span className={stats?.status.telegramProxyEnabled ? 'text-sky-600 font-bold' : 'text-slate-400'}>
                                        {stats?.status.telegramProxyEnabled ? 'فعال' : 'غیرفعال'}
                                    </span>
                                </div>
                                <div className="py-2.5 flex justify-between">
                                    <span>ربات بله</span>
                                    <span className={stats?.status.baleConfigured ? 'text-emerald-600 font-bold' : 'text-slate-400'}>
                                        {stats?.status.baleConfigured ? 'متصل' : 'نیاز به تنظیم'}
                                    </span>
                                </div>
                                <div className="py-2.5 flex justify-between">
                                    <span>پاسخگویی هوش مصنوعی (Gemini)</span>
                                    <span className={stats?.status.aiEnabled && stats?.status.geminiAvailable ? 'text-emerald-600 font-bold' : 'text-slate-400'}>
                                        {stats?.status.aiEnabled ? (stats.status.geminiAvailable ? 'فعال' : 'کلید API تنظیم نشده') : 'غیرفعال'}
                                    </span>
                                </div>
                                <div className="py-2.5 flex justify-between">
                                    <span>چت‌باکس سایت</span>
                                    <span className={stats?.status.chatboxEnabled ? 'text-emerald-600 font-bold' : 'text-slate-400'}>
                                        {stats?.status.chatboxEnabled ? 'فعال' : 'غیرفعال'}
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-3">
                            <h3 className="text-sm font-bold text-slate-800 dark:text-white">دسترسی سریع</h3>
                            <div className="grid grid-cols-2 gap-2.5 text-xs">
                                <button type="button" onClick={() => setActiveTab('INBOX')} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 font-semibold text-right">
                                    ورود به چت یکپارچه
                                </button>
                                <button type="button" onClick={() => setActiveTab('CHANNELS')} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 font-semibold text-right">
                                    ارسال پست در کانال‌ها
                                </button>
                                <button type="button" onClick={() => setActiveTab('WHATSAPP')} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 font-semibold text-right">
                                    اتصال واتساپ من
                                </button>
                                <button type="button" onClick={() => setActiveTab('AUTOMATION')} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 font-semibold text-right">
                                    تنظیم ربات و AI
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {activeTab === 'INBOX' && <UnifiedInboxTab showToast={showToast} />}
            {activeTab === 'CHANNELS' && <ChannelsBroadcastTab showToast={showToast} />}
            {activeTab === 'WHATSAPP' && <WhatsAppConnectTab showToast={showToast} />}
            {activeTab === 'AUTOMATION' && <BotAutomationTab isAdmin={isAdmin} showToast={showToast} />}
            {activeTab === 'CHATBOX' && <SiteChatboxTab isAdmin={isAdmin} showToast={showToast} />}
            {activeTab === 'COMMENTS' && <WpCommentsTab showToast={showToast} />}
            {activeTab === 'WP_SUITE' && isAdmin && <WpSeoContentSuiteTab showToast={showToast} />}
        </div>
    );
};

export default SocialMediaDashboardPage;

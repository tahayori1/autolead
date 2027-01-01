
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
    getAllSurveyJournals,
    getReportsOverview,
    getVoipSummary,
    getUnansweredCallsReport,
    getMeetingsSummary,
    getTelephonyCallLogs,
    getTelephonyCallLogsBatch,
    getLeadHistory,
    getUserByNumber,
    sendMessage,
    sendSMS,
    sendBaleMessage,
    createCustomerJournal,
    updateUser,
    type ServerReportsOverview,
    type ServerVoipSummary,
    type ServerUnansweredCallsReport,
    type ServerMeetingsSummary,
} from '../services/api';
import type { CachedReportsCrmSnapshot } from '../services/db';
import type {
    User,
    Car,
    CarSaleCondition,
    CarOrder,
    CrmCallLog,
    CrmMeeting,
    StaffUser,
    CustomerJournal,
    TelephonyCallLog,
    LeadMessage,
    MyProfile,
    AdCampaign,
} from '../types';
import { OrderStatus, LeadStatus } from '../types';
import Spinner from '../components/Spinner';
import { StaffPerformanceReport } from '../components/StaffPerformanceReport';
import { OperatorCallScoresPage } from './OperatorCallScoresPage';
import CustomerCallAnalyticsPanel from '../components/CustomerCallAnalyticsPanel';
import CustomerSurveyReportPanel from '../components/CustomerSurveyReportPanel';
import UnansweredCallsReportPanel from '../components/UnansweredCallsReportPanel';
import ComplaintsSlaReportPanel from '../components/ComplaintsSlaReportPanel';
import NavatelRecordingsPanel from '../components/NavatelRecordingsPanel';
import LeadDetailHistoryModal from '../components/LeadHistoryModal';
import {
    CrmDatePreset,
    CustomerCallAnalyticsSummary,
    DateRangeMs,
    NormalizedReportCallLog,
    analyzeCustomerCalls,
    formatMinutesSeconds,
    getResponderAliases,
    isTimestampInDateRange,
    normalizePhone10,
    normalizeReportCallLogs,
    parseFlexibleDateMs,
    resolveCrmDateRange,
} from '../utils/customerCallAnalytics';
import { CRM_TICKETS_UPDATED_EVENT, analyzeTicketsSla, getCustomerTickets } from '../utils/crmRequestsStore';
import { MARKETING_STRATEGY_EVENT, getAdChannels } from '../utils/marketingStrategyStore';
import { analyzeChannelSalesAttribution } from '../utils/marketingAnalytics';
import {
    REPORT_AUTO_FRESH_MS,
    clearReportsCache,
    loadReportsCache,
    mergeAndSaveVoipBatch,
    saveReportsCrmSnapshot,
    selectDeltaVoipUsers,
    syncReportsCrmIncremental,
    type VoipCacheMeta,
} from '../utils/reportsCacheStore';

import { motion } from 'framer-motion';
import { 
    BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
    PieChart, Pie, Cell, AreaChart, Area, LineChart, Line, Legend
} from 'recharts';
import { 
    ChartBar, Users, Car as CarIcon, Map, Megaphone, 
    Calendar, Filter, TrendingUp, Activity, ShoppingCart,
    Copy, Check, FileText, Layers, Award, BarChart3, HelpCircle,
    PhoneCall, CheckCircle2, Flame, Share2, FileSpreadsheet, Phone, PhoneMissed,
    Trophy, Search, ArrowUpRight, ArrowDownLeft, Clock,
    Loader2, RefreshCw, Download, Headphones, Hourglass, Eye, ClipboardCheck, AudioLines,
    MessageSquareWarning, Database, Zap, Trash2
} from 'lucide-react';

// Declare moment from global scope
declare const moment: any;

const PERSIAN_MONTHS = [
    'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
    'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'
];

const COLORS = ['#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f43f5e'];

type TimeRange = 'all' | 'today' | 'week' | '28days';

let cachedReportTelephonyLogsByPhone10: Record<string, TelephonyCallLog[]> = {};

export const isAnsweredCall = (c: any) =>
    Boolean(
        c?.isAnswered ??
        (c?.callStatus === 'SUCCESSFUL' ||
            (Number(c?.duration || c?.durationSec || c?.callDuration) > 0))
    );

export const isNewCall = (c: any) =>
    c?.isNew !== undefined
        ? Boolean(c.isNew)
        : (c?.callStatus === 'MISSED' ||
            c?.callStatus === 'NO_ANSWER' ||
            c?.callStatus === 'REJECTED' ||
            (!Number(c?.duration || c?.durationSec || c?.callDuration) && c?.callStatus !== 'SUCCESSFUL'));

const StatCard = ({ title, value, subtitle, icon: Icon, color, delay }: any) => (
    <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay }}
        className="bg-white dark:bg-slate-800 p-6 rounded-[24px] shadow-sm border border-slate-100 dark:border-slate-700 relative overflow-hidden group"
    >
        <div className={`absolute -right-6 -top-6 w-24 h-24 rounded-full opacity-5 transition-transform group-hover:scale-110 ${color}`}></div>
        <div className="flex justify-between items-start mb-4">
            <div>
                <p className="text-xs font-bold text-slate-400 dark:text-slate-500 mb-1">{title}</p>
                <h3 className="text-3xl font-black text-slate-800 dark:text-white font-mono">{value}</h3>
                {subtitle && <p className="text-[10px] text-slate-400 mt-1">{subtitle}</p>}
            </div>
            <div className={`p-3 rounded-2xl ${color} bg-opacity-10 text-slate-700 dark:text-slate-100`}>
                <Icon className="w-6 h-6" />
            </div>
        </div>
    </motion.div>
);

interface ReportsPageProps {
    loggedInUser?: MyProfile | null;
}

const ReportsPage: React.FC<ReportsPageProps> = ({ loggedInUser = null }) => {
    const [users, setUsers] = useState<User[]>([]);
    const [cars, setCars] = useState<Car[]>([]);
    const [conditions, setConditions] = useState<CarSaleCondition[]>([]);
    const [orders, setOrders] = useState<CarOrder[]>([]);
    const [callLogs, setCallLogs] = useState<CrmCallLog[]>([]);
    const [meetings, setMeetings] = useState<CrmMeeting[]>([]);
    const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
    const [customerJournals, setCustomerJournals] = useState<CustomerJournal[]>([]);
    const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
    const [ticketsRevision, setTicketsRevision] = useState<number>(0);
    const [channelsRevision, setChannelsRevision] = useState<number>(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // VoIP Telephony logs state & batch loader
    const [telephonyLogsByPhone10, setTelephonyLogsByPhone10] = useState<Record<string, TelephonyCallLog[]>>(cachedReportTelephonyLogsByPhone10);
    const [voipMetaByPhone10, setVoipMetaByPhone10] = useState<Record<string, VoipCacheMeta>>({});
    const [loadingPhone10Set, setLoadingPhone10Set] = useState<Set<string>>(new Set());
    const [isBatchAnalyticsLoading, setIsBatchAnalyticsLoading] = useState<boolean>(false);
    const [batchAnalyticsProgress, setBatchAnalyticsProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
    const [aliasRevision, setAliasRevision] = useState<number>(0);
    const hasAutoLoadedVoipRef = useRef<boolean>(false);

    // Persistent IndexedDB cache & incremental delta-sync state
    const crmSnapshotRef = useRef<CachedReportsCrmSnapshot | null>(null);
    const [isCacheHydrated, setIsCacheHydrated] = useState<boolean>(false);
    const [loadedFromCache, setLoadedFromCache] = useState<boolean>(false);
    const [lastSyncedMs, setLastSyncedMs] = useState<number | null>(null);
    const [isIncrementalSyncing, setIsIncrementalSyncing] = useState<boolean>(false);
    const [lastDeltaInfo, setLastDeltaInfo] = useState<string | null>(null);

    // Sub-tab selection and notifications
    const [activeSubTab, setActiveSubTab] = useState<'kpis' | 'analytics' | 'meetings' | 'callLogs' | 'missedCalls' | 'voipAnalytics' | 'recordings' | 'surveyReport' | 'complaintsSla' | 'staffPerformance' | 'operatorScores'>('kpis');

    // VoIP Analytics date filter state (for CustomerCallAnalyticsPanel)
    const [voipDatePreset, setVoipDatePreset] = useState<CrmDatePreset>('all');
    const [voipDateFrom, setVoipDateFrom] = useState<string>('');
    const [voipDateTo, setVoipDateTo] = useState<string>('');
    const [isRefreshingJournals, setIsRefreshingJournals] = useState<boolean>(false);

    // Fast server-side aggregated report snapshots across entire MySQL database
    const [serverOverview, setServerOverview] = useState<ServerReportsOverview | null>(null);
    const [serverVoipSummary, setServerVoipSummary] = useState<ServerVoipSummary | null>(null);
    const [serverUnanswered, setServerUnanswered] = useState<ServerUnansweredCallsReport | null>(null);
    const [serverMeetingsSummary, setServerMeetingsSummary] = useState<ServerMeetingsSummary | null>(null);

    // Lead Detail Modal state for opening customer files from VoIP analytics / Call Logs / Surveys / Complaints
    const [isDetailModalOpen, setIsDetailModalOpen] = useState<boolean>(false);
    const [selectedLead, setSelectedLead] = useState<User | null>(null);
    const [modalMessages, setModalMessages] = useState<LeadMessage[]>([]);
    const [modalFullUser, setModalFullUser] = useState<User | null>(null);
    const [modalLoading, setModalLoading] = useState<boolean>(false);
    const [modalError, setModalError] = useState<string | null>(null);
    const [modalInitialTab, setModalInitialTab] = useState<'COMBINED_HISTORY' | 'EDIT_LEAD' | 'BEHAVIOR_RATING' | 'SURVEYS' | 'REQUESTS_COMPLAINTS'>('COMBINED_HISTORY');

    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

    // Call logs tab filtering and search state
    const [callLogsFilter, setCallLogsFilter] = useState<'all' | 'new' | 'answered' | 'outbound' | 'inbound'>('all');
    const [callLogsSearch, setCallLogsSearch] = useState<string>('');
    const [callLogsVisibleCount, setCallLogsVisibleCount] = useState<number>(50);

    const showToast = (message: string, type: 'success' | 'error' = 'success') => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 3000);
    };

    const copyToClipboard = (text: string) => {
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(() => {
                showToast('گزارش با موفقیت در حافظه کپی شد', 'success');
            }).catch(() => {
                fallbackCopyTextToClipboard(text);
            });
        } else {
            fallbackCopyTextToClipboard(text);
        }
    };

    const fallbackCopyTextToClipboard = (text: string) => {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.position = "fixed";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        try {
            document.execCommand('copy');
            showToast('گزارش با موفقیت در حافظه کپی شد', 'success');
        } catch (err) {
            console.error('Fallback: Oops, unable to copy', err);
            showToast('خطا در کپی گزارش', 'error');
        }
        document.body.removeChild(textArea);
    };

    // Calculate KPI Stats (after normalizedCallLogs is declared below? No—moved below filters, so keep placeholder comment here)

    const handleCopyReport = (period: 'today' | 'week' | '28days' | 'all') => {
        const nowStr = moment().locale('fa').format('YYYY/MM/DD');
        let text = '';

        if (period === 'today') {
            const count = kpiStats.daily.count;
            const status = kpiStats.daily.status;
            const calls = kpiStats.daily.calls;
            text = `📊 *گزارش سرنخ‌ها و فعالیت‌های CRM امروز* 📊
📅 تاریخ: ${nowStr}
⚡ تعداد کل ورودی: ${count.toLocaleString('fa-IR')} سرنخ 🆕
📞 تماس‌های ثبت‌شده: ${calls.total.toLocaleString('fa-IR')} تماس (${calls.answered.toLocaleString('fa-IR')} پاسخ داده شده | ${calls.newCalls.toLocaleString('fa-IR')} تماس جدید/بی‌پاسخ)

---
🔍 *تفکیک وضعیت سرنخ‌های امروز:*
🆕 جدید: ${status[LeadStatus.NEW].toLocaleString('fa-IR')}
📞 تماس گرفته شده: ${status[LeadStatus.CONTACTED].toLocaleString('fa-IR')}
👥 جلسه حضوری: ${status[LeadStatus.MEETING].toLocaleString('fa-IR')}
💬 در حال مذاکره: ${status[LeadStatus.NEGOTIATION].toLocaleString('fa-IR')}
🎉 موفق (خرید): ${status[LeadStatus.WON].toLocaleString('fa-IR')}
❌ ناموفق: ${status[LeadStatus.LOST].toLocaleString('fa-IR')}
☎️ پاسخ نداد: ${status[LeadStatus.NO_ANSWER].toLocaleString('fa-IR')}

🚗 *سیستم مدیریت سرنخ‌های حسینی خودرو*`;
        } else if (period === 'week') {
            const count = kpiStats.weekly.count;
            const status = kpiStats.weekly.status;
            const calls = kpiStats.weekly.calls;
            text = `📊 *گزارش سرنخ‌ها و فعالیت‌های CRM این هفته (۷ روز اخیر)* 📊
📅 تاریخ گزارش: ${nowStr}
⚡ تعداد کل ورودی: ${count.toLocaleString('fa-IR')} سرنخ 📅
📞 تماس‌های ثبت‌شده: ${calls.total.toLocaleString('fa-IR')} تماس (${calls.answered.toLocaleString('fa-IR')} پاسخ داده شده | ${calls.newCalls.toLocaleString('fa-IR')} تماس جدید/بی‌پاسخ)

---
🔍 *تفکیک وضعیت سرنخ‌های این هفته:*
🆕 جدید: ${status[LeadStatus.NEW].toLocaleString('fa-IR')}
📞 تماس گرفته شده: ${status[LeadStatus.CONTACTED].toLocaleString('fa-IR')}
👥 جلسه حضوری: ${status[LeadStatus.MEETING].toLocaleString('fa-IR')}
💬 در حال مذاکره: ${status[LeadStatus.NEGOTIATION].toLocaleString('fa-IR')}
🎉 موفق (خرید): ${status[LeadStatus.WON].toLocaleString('fa-IR')}
❌ ناموفق: ${status[LeadStatus.LOST].toLocaleString('fa-IR')}
☎️ پاسخ نداد: ${status[LeadStatus.NO_ANSWER].toLocaleString('fa-IR')}

🚗 *سیستم مدیریت سرنخ‌های حسینی خودرو*`;
        } else if (period === '28days') {
            const count = kpiStats.month28.count;
            const status = kpiStats.month28.status;
            const calls = kpiStats.month28.calls;
            text = `📊 *گزارش سرنخ‌ها و فعالیت‌های CRM در ۲۸ روز اخیر* 📊
📅 تاریخ گزارش: ${nowStr}
⚡ تعداد کل ورودی: ${count.toLocaleString('fa-IR')} سرنخ 🗓️
📞 تماس‌های ثبت‌شده: ${calls.total.toLocaleString('fa-IR')} تماس (${calls.answered.toLocaleString('fa-IR')} پاسخ داده شده | ${calls.newCalls.toLocaleString('fa-IR')} تماس جدید/بی‌پاسخ)

---
🔍 *تفکیک وضعیت سرنخ‌های ۲۸ روز اخیر:*
🆕 جدید: ${status[LeadStatus.NEW].toLocaleString('fa-IR')}
📞 تماس گرفته شده: ${status[LeadStatus.CONTACTED].toLocaleString('fa-IR')}
👥 جلسه حضوری: ${status[LeadStatus.MEETING].toLocaleString('fa-IR')}
💬 در حال مذاکره: ${status[LeadStatus.NEGOTIATION].toLocaleString('fa-IR')}
🎉 موفق (خرید): ${status[LeadStatus.WON].toLocaleString('fa-IR')}
❌ ناموفق: ${status[LeadStatus.LOST].toLocaleString('fa-IR')}
☎️ پاسخ نداد: ${status[LeadStatus.NO_ANSWER].toLocaleString('fa-IR')}

🚗 *سیستم مدیریت سرنخ‌های حسینی خودرو*`;
        } else {
            text = `📊 *گزارش جامع شاخص‌های کلیدی عملکرد (KPI) و تعاملات CRM* 📊
📅 تاریخ گزارش: ${nowStr}

---
🔥 *۱. لیدهای ورودی جدید:*
▪️ امروز: ${kpiStats.daily.count.toLocaleString('fa-IR')} سرنخ 🆕
▪️ این هفته: ${kpiStats.weekly.count.toLocaleString('fa-IR')} سرنخ 📅
▪️ ۲۸ روز اخیر: ${kpiStats.month28.count.toLocaleString('fa-IR')} سرنخ 🗓️

---
📞 *۲. شاخص تماس‌های CRM:*
▪️ کل تماس‌ها: ${kpiStats.allCalls.total.toLocaleString('fa-IR')} تماس
▪️ تماس‌های پاسخ داده شده: ${kpiStats.allCalls.answered.toLocaleString('fa-IR')} تماس ✅
▪️ تماس‌های جدید و بی‌پاسخ (در انتظار پیگیری): ${kpiStats.allCalls.newCalls.toLocaleString('fa-IR')} تماس ⏳
▪️ خروجی توسط کارشناسان: ${kpiStats.allCalls.outbound.toLocaleString('fa-IR')} | ورودی: ${kpiStats.allCalls.inbound.toLocaleString('fa-IR')}

---
⚡ *۳. وضعیت بررسی سرنخ‌های امروز:*
🆕 جدید: ${kpiStats.daily.status[LeadStatus.NEW].toLocaleString('fa-IR')}
📞 تماس گرفته شده: ${kpiStats.daily.status[LeadStatus.CONTACTED].toLocaleString('fa-IR')}
👥 جلسه حضوری: ${kpiStats.daily.status[LeadStatus.MEETING].toLocaleString('fa-IR')}
💬 در حال مذاکره: ${kpiStats.daily.status[LeadStatus.NEGOTIATION].toLocaleString('fa-IR')}
🎉 موفق (خرید): ${kpiStats.daily.status[LeadStatus.WON].toLocaleString('fa-IR')}
❌ ناموفق: ${kpiStats.daily.status[LeadStatus.LOST].toLocaleString('fa-IR')}
☎️ پاسخ نداد: ${kpiStats.daily.status[LeadStatus.NO_ANSWER].toLocaleString('fa-IR')}

---
📈 *۴. وضعیت بررسی سرنخ‌های این هفته:*
🆕 جدید: ${kpiStats.weekly.status[LeadStatus.NEW].toLocaleString('fa-IR')}
📞 تماس گرفته شده: ${kpiStats.weekly.status[LeadStatus.CONTACTED].toLocaleString('fa-IR')}
👥 جلسه حضوری: ${kpiStats.weekly.status[LeadStatus.MEETING].toLocaleString('fa-IR')}
💬 در حال مذاکره: ${kpiStats.weekly.status[LeadStatus.NEGOTIATION].toLocaleString('fa-IR')}
🎉 موفق (خرید): ${kpiStats.weekly.status[LeadStatus.WON].toLocaleString('fa-IR')}
❌ ناموفق: ${kpiStats.weekly.status[LeadStatus.LOST].toLocaleString('fa-IR')}
☎️ پاسخ نداد: ${kpiStats.weekly.status[LeadStatus.NO_ANSWER].toLocaleString('fa-IR')}

---
📊 *۵. وضعیت بررسی سرنخ‌های ۲۸ روز اخیر:*
🆕 جدید: ${kpiStats.month28.status[LeadStatus.NEW].toLocaleString('fa-IR')}
📞 تماس گرفته شده: ${kpiStats.month28.status[LeadStatus.CONTACTED].toLocaleString('fa-IR')}
👥 جلسه حضوری: ${kpiStats.month28.status[LeadStatus.MEETING].toLocaleString('fa-IR')}
💬 در حال مذاکره: ${kpiStats.month28.status[LeadStatus.NEGOTIATION].toLocaleString('fa-IR')}
🎉 موفق (خرید): ${kpiStats.month28.status[LeadStatus.WON].toLocaleString('fa-IR')}
❌ ناموفق: ${kpiStats.month28.status[LeadStatus.LOST].toLocaleString('fa-IR')}
☎️ پاسخ نداد: ${kpiStats.month28.status[LeadStatus.NO_ANSWER].toLocaleString('fa-IR')}

---
🏆 *۶. قیف فروش کل:*
🏁 سرنخ‌های جدید: ${kpiStats.funnel[LeadStatus.NEW].toLocaleString('fa-IR')}
📞 تماس‌های برقرار شده: ${kpiStats.funnel[LeadStatus.CONTACTED].toLocaleString('fa-IR')}
👥 جلسات حضوری: ${kpiStats.funnel[LeadStatus.MEETING].toLocaleString('fa-IR')}
💬 مذاکرات نهایی: ${kpiStats.funnel[LeadStatus.NEGOTIATION].toLocaleString('fa-IR')}
✅ خریدهای موفق: ${kpiStats.funnel[LeadStatus.WON].toLocaleString('fa-IR')}

🚗 *سیستم هوشمند مدیریت سرنخ‌های حسینی خودرو*`;
        }

        copyToClipboard(text);
    };

    // Advanced Custom Date Range Filters
    const [useCustomRange, setUseCustomRange] = useState<boolean>(false);
    
    const [customStartYear, setCustomStartYear] = useState<string>('1405');
    const [customStartMonth, setCustomStartMonth] = useState<string>('01');
    const [customStartDay, setCustomStartDay] = useState<string>('01');

    const [customEndYear, setCustomEndYear] = useState<string>('1405');
    const [customEndMonth, setCustomEndMonth] = useState<string>('12');
    const [customEndDay, setCustomEndDay] = useState<string>('29');

    // Report customization states
    const [reportTitle, setReportTitle] = useState<string>('گزارش جامع شاخص‌های کلیدی عملکرد (KPI)');
    const [reportSignature, setReportSignature] = useState<string>('🚗 سیستم هوشمند مدیریت سرنخ‌های حسینی خودرو');
    const [reportCustomNote, setReportCustomNote] = useState<string>('');
    const [includeDetails, setIncludeDetails] = useState<boolean>(true);
    const [includeSources, setIncludeSources] = useState<boolean>(true);
    const [includeMetrics, setIncludeMetrics] = useState<boolean>(true);
    const [previewPeriod, setPreviewPeriod] = useState<'today' | 'week' | '28days' | 'custom' | 'all'>('today');

    // Set custom date defaults to current Persian month start/today
    useEffect(() => {
        try {
            const now = moment().locale('fa');
            const currentJYear = now.jYear().toString();
            const currentJMonth = (now.jMonth() + 1).toString().padStart(2, '0');
            const currentJDay = now.jDate().toString().padStart(2, '0');
            
            setCustomStartYear(currentJYear);
            setCustomStartMonth(currentJMonth);
            setCustomStartDay('01');
            
            setCustomEndYear(currentJYear);
            setCustomEndMonth(currentJMonth);
            setCustomEndDay(currentJDay);
        } catch (e) {
            console.error("Error setting custom date defaults", e);
        }
    }, []);

    // Filters
    const [selectedMonth, setSelectedMonth] = useState<string>('all');
    const [selectedDay, setSelectedDay] = useState<string>('all');
    const [timeRange, setTimeRange] = useState<TimeRange>('all');
    const [operatorFilter, setOperatorFilter] = useState<string>('');

    const applyCrmSnapshotToState = useCallback((snapshot: CachedReportsCrmSnapshot) => {
        crmSnapshotRef.current = snapshot;
        setUsers(snapshot.users);
        setCars(snapshot.cars);
        setConditions(snapshot.conditions);
        setOrders(snapshot.orders);
        setCallLogs(snapshot.callLogs);
        setMeetings(snapshot.meetings);
        setStaffUsers(snapshot.staffUsers);
        setCustomerJournals(snapshot.customerJournals);
        setCampaigns(snapshot.campaigns);
        setLastSyncedMs(snapshot.updatedAtMs);
    }, []);

    const formatDeltaSummaryFa = useCallback((parts: {
        usersAdded: number;
        usersUpdated: number;
        callLogsAdded: number;
        ordersChanged: number;
        meetingsChanged: number;
        journalsChanged: number;
        voipLegsAdded?: number;
        voipPhonesSynced?: number;
        skippedStatic?: boolean;
    }): string => {
        const items: string[] = [];
        const totalLeadChanges = parts.usersAdded + parts.usersUpdated;
        if (totalLeadChanges > 0) items.push(`${totalLeadChanges.toLocaleString('fa-IR')} سرنخ جدید/ویرایش`);
        if (parts.callLogsAdded > 0) items.push(`${parts.callLogsAdded.toLocaleString('fa-IR')} تماس CRM جدید`);
        if (parts.ordersChanged > 0) items.push(`${parts.ordersChanged.toLocaleString('fa-IR')} سفارش`);
        if (parts.meetingsChanged > 0) items.push(`${parts.meetingsChanged.toLocaleString('fa-IR')} جلسه`);
        if (parts.journalsChanged > 0) items.push(`${parts.journalsChanged.toLocaleString('fa-IR')} یادداشت/نظرسنجی`);
        if ((parts.voipLegsAdded || 0) > 0) items.push(`${(parts.voipLegsAdded || 0).toLocaleString('fa-IR')} رکورد جدید VoIP`);

        if (items.length === 0) {
            return parts.skippedStatic
                ? 'اطلاعات به‌روز است (بدون تغییر جدید؛ درخواست‌های تکراری ارسال نشد)'
                : 'اطلاعات کامل همگام‌سازی شد (بدون تغییر جدید)';
        }
        return `تغییرات اعمال‌شده: ${items.join(' • ')}`;
    }, []);

    const runIncrementalSync = useCallback(async (options?: { forceFull?: boolean; silent?: boolean }) => {
        const forceFull = Boolean(options?.forceFull);
        const silent = Boolean(options?.silent);
        if (isIncrementalSyncing) return null;

        setIsIncrementalSyncing(true);
        setError(null);
        try {
            const { snapshot, delta } = await syncReportsCrmIncremental(crmSnapshotRef.current, forceFull);
            applyCrmSnapshotToState(snapshot);
            setLoadedFromCache(false);

            const summaryText = formatDeltaSummaryFa({
                usersAdded: delta.usersAdded,
                usersUpdated: delta.usersUpdated,
                callLogsAdded: delta.callLogsAdded,
                ordersChanged: delta.ordersChanged,
                meetingsChanged: delta.meetingsChanged,
                journalsChanged: delta.journalsChanged,
                skippedStatic: delta.skippedStaticRequests,
            });
            setLastDeltaInfo(summaryText);
            if (!silent) {
                showToast(
                    forceFull
                        ? 'بازسازی کامل کش گزارشات با موفقیت انجام شد'
                        : summaryText,
                    'success'
                );
            }
            return { snapshot, delta };
        } catch (err) {
            if (!crmSnapshotRef.current) {
                setError('خطا در دریافت اطلاعات گزارشات');
            } else if (!silent) {
                showToast('خطا در بروزرسانی از سرور؛ نمایش آخرین نسخه کش', 'error');
            }
            return null;
        } finally {
            setIsIncrementalSyncing(false);
        }
    }, [applyCrmSnapshotToState, formatDeltaSummaryFa, isIncrementalSyncing]);

    // Initial mount: hydrate instantly from IndexedDB cache; only query server incrementally if stale or empty
    useEffect(() => {
        let cancelled = false;
        const initCacheAndReports = async () => {
            try {
                const cached = await loadReportsCache();
                if (cancelled) return;

                if (Object.keys(cached.telephonyByPhone10).length > 0) {
                    cachedReportTelephonyLogsByPhone10 = {
                        ...cachedReportTelephonyLogsByPhone10,
                        ...cached.telephonyByPhone10,
                    };
                    setTelephonyLogsByPhone10(cachedReportTelephonyLogsByPhone10);
                    setVoipMetaByPhone10(cached.voipMetaByPhone10);
                }

                if (cached.crmSnapshot && cached.crmSnapshot.users.length > 0) {
                    applyCrmSnapshotToState(cached.crmSnapshot);
                    setLoadedFromCache(true);
                    setLoading(false);
                    setIsCacheHydrated(true);

                    const ageMs = Date.now() - (cached.crmSnapshot.updatedAtMs || 0);
                    if (ageMs < REPORT_AUTO_FRESH_MS) {
                        setLastDeltaInfo('بارگذاری فوری از کش مرورگر (بدون ارسال درخواست سنگین به سرور)');
                        return;
                    }

                    // Background lightweight delta sync when cache is older than 15 minutes
                    await runIncrementalSync({ forceFull: false, silent: true });
                    return;
                }

                // Cold start: no IndexedDB snapshot yet -> fetch full initial snapshot & persist
                setIsCacheHydrated(true);
                setLoading(true);
                await runIncrementalSync({ forceFull: true, silent: true });
            } finally {
                if (!cancelled) {
                    setLoading(false);
                    setIsCacheHydrated(true);
                }
            }
        };

        initCacheAndReports();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const loadServerAggregates = useCallback(async (forceRefresh = false) => {
        const ov = await getReportsOverview(forceRefresh).catch(() => null);
        if (ov) setServerOverview(ov);
        const mtg = await getMeetingsSummary({ forceRefresh }).catch(() => null);
        if (mtg) setServerMeetingsSummary(mtg);
        const voip = await getVoipSummary({ forceRefresh }).catch(() => null);
        if (voip) setServerVoipSummary(voip);
        const missed = await getUnansweredCallsReport({ forceRefresh, limit: 250 }).catch(() => null);
        if (missed) setServerUnanswered(missed);
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            void loadServerAggregates(false);
        }, 350);
        return () => clearTimeout(timer);
    }, [loadServerAggregates]);

    useEffect(() => {
        const handleRefresh = () => {
            runIncrementalSync({ forceFull: false, silent: true });
            loadServerAggregates(true);
        };
        const handleTicketsUpdated = () => setTicketsRevision((v) => v + 1);
        const handleChannelsUpdated = () => setChannelsRevision((v) => v + 1);
        window.addEventListener('app-refresh', handleRefresh);
        window.addEventListener(CRM_TICKETS_UPDATED_EVENT, handleTicketsUpdated);
        window.addEventListener(MARKETING_STRATEGY_EVENT, handleChannelsUpdated);
        return () => {
            window.removeEventListener('app-refresh', handleRefresh);
            window.removeEventListener(CRM_TICKETS_UPDATED_EVENT, handleTicketsUpdated);
            window.removeEventListener(MARKETING_STRATEGY_EVENT, handleChannelsUpdated);
        };
    }, [runIncrementalSync, loadServerAggregates]);

    const handleTimeRangeChange = (range: TimeRange) => {
        setTimeRange(range);
        setSelectedMonth('all');
        setSelectedDay('all');
        setUseCustomRange(false);
    };

    const handleManualFilterChange = (type: 'month' | 'day', value: string) => {
        if (type === 'month') {
            setSelectedMonth(value);
            if (value === 'all') setSelectedDay('all');
        } else {
            setSelectedDay(value);
        }
        setTimeRange('all');
        setUseCustomRange(false);
    };

    const startMoment = useMemo(() => {
        try {
            return moment(`${customStartYear}/${customStartMonth}/${customStartDay}`, 'jYYYY/jMM/jDD').locale('fa').startOf('day');
        } catch(e) {
            return null;
        }
    }, [customStartYear, customStartMonth, customStartDay]);

    const endMoment = useMemo(() => {
        try {
            return moment(`${customEndYear}/${customEndMonth}/${customEndDay}`, 'jYYYY/jMM/jDD').locale('fa').endOf('day');
        } catch(e) {
            return null;
        }
    }, [customEndYear, customEndMonth, customEndDay]);

    // Global date range shared across KPIs, analytics, meetings, and callLogs tabs
    const reportsDateRange = useMemo<DateRangeMs | null>(() => {
        try {
            const now = moment().locale('fa');
            if (useCustomRange) {
                const startMs = startMoment && startMoment.isValid() ? startMoment.valueOf() : null;
                const endMs = endMoment && endMoment.isValid() ? endMoment.valueOf() : null;
                if (startMs === null && endMs === null) return null;
                return {
                    startMs,
                    endMs,
                    label: `${customStartYear}/${customStartMonth}/${customStartDay} تا ${customEndYear}/${customEndMonth}/${customEndDay}`,
                };
            }
            if (timeRange === 'today') {
                return {
                    startMs: now.clone().startOf('day').valueOf(),
                    endMs: now.clone().endOf('day').valueOf(),
                    label: 'امروز',
                };
            }
            if (timeRange === 'week') {
                return {
                    startMs: now.clone().subtract(6, 'days').startOf('day').valueOf(),
                    endMs: now.clone().endOf('day').valueOf(),
                    label: 'هفته اخیر (۷ روز)',
                };
            }
            if (timeRange === '28days') {
                return {
                    startMs: now.clone().subtract(27, 'days').startOf('day').valueOf(),
                    endMs: now.clone().endOf('day').valueOf(),
                    label: '۲۸ روز اخیر',
                };
            }
            if (selectedMonth !== 'all') {
                const monthIdx = parseInt(selectedMonth, 10);
                const jYear = now.jYear();
                const jMonthNum = monthIdx + 1;
                if (selectedDay !== 'all') {
                    const dayM = moment(`${jYear}/${jMonthNum}/${selectedDay}`, 'jYYYY/jM/jD').locale('fa');
                    if (dayM.isValid()) {
                        return {
                            startMs: dayM.clone().startOf('day').valueOf(),
                            endMs: dayM.clone().endOf('day').valueOf(),
                            label: `${selectedDay} ${PERSIAN_MONTHS[monthIdx]}`,
                        };
                    }
                } else {
                    const monthStart = moment(`${jYear}/${jMonthNum}/1`, 'jYYYY/jM/jD').locale('fa').startOf('day');
                    const daysInMonth = moment.jDaysInMonth(jYear, monthIdx);
                    const monthEnd = moment(`${jYear}/${jMonthNum}/${daysInMonth}`, 'jYYYY/jM/jD').locale('fa').endOf('day');
                    if (monthStart.isValid() && monthEnd.isValid()) {
                        return {
                            startMs: monthStart.valueOf(),
                            endMs: monthEnd.valueOf(),
                            label: PERSIAN_MONTHS[monthIdx],
                        };
                    }
                }
            }
        } catch {
            // fallback
        }
        return null;
    }, [useCustomRange, startMoment, endMoment, customStartYear, customStartMonth, customStartDay, customEndYear, customEndMonth, customEndDay, timeRange, selectedMonth, selectedDay]);

    const voipDateRange = useMemo(
        () => resolveCrmDateRange(voipDatePreset, voipDateFrom, voipDateTo),
        [voipDatePreset, voipDateFrom, voipDateTo]
    );

    // Unified Normalized Call Logs (combines /callLogs + per-customer VoIP telephony logs, properly mapped & deduplicated)
    const normalizedCallLogs = useMemo<NormalizedReportCallLog[]>(() => {
        const aliases = getResponderAliases();
        return normalizeReportCallLogs(callLogs as any[], telephonyLogsByPhone10, users, staffUsers, aliases);
    }, [callLogs, telephonyLogsByPhone10, users, staffUsers, aliasRevision]);

    const dateFilteredCallLogs = useMemo(() => {
        if (!reportsDateRange) return normalizedCallLogs;
        return normalizedCallLogs.filter((c) => {
            if (c.timestampMs === null) return false;
            if (reportsDateRange.startMs !== null && c.timestampMs < reportsDateRange.startMs) return false;
            if (reportsDateRange.endMs !== null && c.timestampMs > reportsDateRange.endMs) return false;
            return true;
        });
    }, [normalizedCallLogs, reportsDateRange]);

    const availableCallResponders = useMemo(() => {
        const map = new globalThis.Map<string, string>();
        dateFilteredCallLogs.forEach((c) => {
            if (!c.agentName || c.agentName === 'سیستم خودکار') return;
            const key = c.responderKey || c.agentName;
            if (!map.has(key)) map.set(key, c.agentName);
        });
        return Array.from(map.entries())
            .map(([key, name]) => ({ key, name }))
            .sort((a, b) => a.name.localeCompare(b.name, 'fa-IR'));
    }, [dateFilteredCallLogs]);

    const filteredCallLogsList = useMemo(() => {
        let list = dateFilteredCallLogs;

        if (operatorFilter) {
            list = list.filter((c) => c.responderKey === operatorFilter || c.agentName === operatorFilter);
        }

        if (callLogsFilter === 'new') {
            list = list.filter((c) => c.isNew);
        } else if (callLogsFilter === 'answered') {
            list = list.filter((c) => c.isAnswered);
        } else if (callLogsFilter === 'outbound') {
            list = list.filter((c) => c.callType === 'OUTBOUND');
        } else if (callLogsFilter === 'inbound') {
            list = list.filter((c) => c.callType === 'INBOUND');
        }

        if (callLogsSearch.trim()) {
            const query = callLogsSearch.trim().toLowerCase();
            list = list.filter((c) =>
                c.customerNumber.toLowerCase().includes(query) ||
                c.customerFormatted.toLowerCase().includes(query) ||
                c.customerName.toLowerCase().includes(query) ||
                c.agentName.toLowerCase().includes(query) ||
                c.notes.toLowerCase().includes(query) ||
                c.queueName.toLowerCase().includes(query)
            );
        }

        return list;
    }, [dateFilteredCallLogs, operatorFilter, callLogsFilter, callLogsSearch]);

    const callLogsTotals = useMemo(() => {
        let answered = 0;
        let newCalls = 0;
        let inbound = 0;
        let outbound = 0;
        let totalTalkSec = 0;
        let totalWaitSec = 0;
        let waitSamples = 0;

        const target = operatorFilter
            ? dateFilteredCallLogs.filter((c) => c.responderKey === operatorFilter || c.agentName === operatorFilter)
            : dateFilteredCallLogs;

        target.forEach((c) => {
            if (c.isAnswered) answered += 1;
            if (c.isNew) newCalls += 1;
            if (c.callType === 'INBOUND') inbound += 1;
            else outbound += 1;
            totalTalkSec += c.durationSec;
            if (c.waitSec > 0) {
                totalWaitSec += c.waitSec;
                waitSamples += 1;
            }
        });

        return {
            total: target.length,
            answered,
            newCalls,
            inbound,
            outbound,
            totalTalkSec,
            avgWaitSec: waitSamples > 0 ? Math.round(totalWaitSec / waitSamples) : 0,
        };
    }, [dateFilteredCallLogs, operatorFilter]);

    const dateFilteredMeetings = useMemo(() => {
        if (!reportsDateRange) return meetings;
        return meetings.filter((m) => isTimestampInDateRange(m.meetingDate || m.createdAt, reportsDateRange));
    }, [meetings, reportsDateRange]);

    const dateFilteredJournals = useMemo(() => {
        if (!reportsDateRange) return customerJournals;
        return customerJournals.filter((j) => isTimestampInDateRange(j.createdAt, reportsDateRange));
    }, [customerJournals, reportsDateRange]);

    // Sort users newest-first and deduplicate by valid 10-digit phone for VoIP analysis
    const voipScopeUsers = useMemo(() => {
        const withPhone = users.filter((u) => Boolean(normalizePhone10(u.Number)));
        return [...withPhone].sort((a, b) => {
            const ta = parseFlexibleDateMs(a.updatedAt || a.RegisterTime || a.createdAt) ?? 0;
            const tb = parseFlexibleDateMs(b.updatedAt || b.RegisterTime || b.createdAt) ?? 0;
            return tb - ta;
        });
    }, [users]);

    const voipTableUsers = useMemo(() => {
        const loaded: User[] = [];
        const unloaded: User[] = [];
        voipScopeUsers.forEach((u) => {
            const p10 = normalizePhone10(u.Number);
            if (p10 && telephonyLogsByPhone10[p10]) loaded.push(u);
            else unloaded.push(u);
        });
        return [...loaded, ...unloaded].slice(0, Math.max(60, loaded.length));
    }, [voipScopeUsers, telephonyLogsByPhone10]);

    const callAnalyticsByPhone10 = useMemo<Record<string, CustomerCallAnalyticsSummary>>(() => {
        const aliases = getResponderAliases();
        const result: Record<string, CustomerCallAnalyticsSummary> = {};
        const phoneSamples = new globalThis.Map<string, string>();
        users.forEach((u) => {
            const p10 = normalizePhone10(u.Number);
            if (p10 && !phoneSamples.has(p10)) {
                phoneSamples.set(p10, u.Number);
            }
        });
        Object.entries(telephonyLogsByPhone10).forEach(([phone10, logs]) => {
            const rawPhone = phoneSamples.get(phone10) || (phone10.startsWith('9') ? `0${phone10}` : phone10);
            result[phone10] = analyzeCustomerCalls(rawPhone, logs, staffUsers, aliases, callLogs, voipDateRange);
        });
        return result;
    }, [users, telephonyLogsByPhone10, staffUsers, aliasRevision, callLogs, voipDateRange]);

    const effectiveCallLogsForStaff = useMemo<CrmCallLog[]>(() => {
        return normalizedCallLogs.map((c) => ({
            id: c.id,
            userId: c.userId || 0,
            customerNumber: c.customerNumber,
            customerName: c.customerName,
            agentName: c.agentName,
            callType: c.callType,
            callStatus: c.callStatus,
            duration: c.durationSec,
            timestamp: c.timestamp,
            notes: c.notes,
        }));
    }, [normalizedCallLogs]);

    const loadSinglePhoneAnalytics = useCallback(async (phone: string) => {
        const phone10 = normalizePhone10(phone);
        if (!phone10) return;
        setLoadingPhone10Set((prev) => {
            const next = new Set(prev);
            next.add(phone10);
            return next;
        });
        try {
            const logs = await getTelephonyCallLogs(phone).catch(() => [] as TelephonyCallLog[]);
            const safeLogs = Array.isArray(logs) ? logs : [];
            const { updatedMap, updatedMeta } = await mergeAndSaveVoipBatch(
                cachedReportTelephonyLogsByPhone10,
                [{ phone10, rawPhone: phone, logs: safeLogs }]
            );
            cachedReportTelephonyLogsByPhone10 = { ...cachedReportTelephonyLogsByPhone10, ...updatedMap };
            setTelephonyLogsByPhone10((prev) => ({ ...prev, ...updatedMap }));
            setVoipMetaByPhone10((prev) => ({ ...prev, ...updatedMeta }));
        } finally {
            setLoadingPhone10Set((prev) => {
                const next = new Set(prev);
                next.delete(phone10);
                return next;
            });
        }
    }, []);

    const loadUsersPhoneAnalytics = useCallback(async (targetUsers: User[], onlyMissing = false): Promise<number> => {
        if (isBatchAnalyticsLoading) return 0;
        const distinctPhones = new globalThis.Map<string, string>();
        targetUsers.forEach((u) => {
            const p10 = normalizePhone10(u.Number);
            if (!p10 || distinctPhones.has(p10)) return;
            if (onlyMissing && cachedReportTelephonyLogsByPhone10[p10]) return;
            distinctPhones.set(p10, u.Number);
        });

        const queue = Array.from(distinctPhones.entries());
        if (queue.length === 0) return 0;

        setIsBatchAnalyticsLoading(true);
        setBatchAnalyticsProgress({ done: 0, total: queue.length });
        let totalNewLegs = 0;

        try {
            const BATCH_SIZE = 40;
            let completed = 0;
            for (let i = 0; i < queue.length; i += BATCH_SIZE) {
                const chunk = queue.slice(i, i + BATCH_SIZE);
                setLoadingPhone10Set((prev) => {
                    const next = new Set(prev);
                    chunk.forEach(([p10]) => next.add(p10));
                    return next;
                });

                const batchMap = await getTelephonyCallLogsBatch(chunk.map(([, rawNum]) => rawNum));

                const batchToPersist: Array<{ phone10: string; rawPhone: string; logs: TelephonyCallLog[] }> = [];
                chunk.forEach(([p10, rawPhone]) => {
                    const foundLogs = batchMap[p10];
                    if (Array.isArray(foundLogs)) {
                        batchToPersist.push({ phone10: p10, rawPhone, logs: foundLogs });
                    } else if (!cachedReportTelephonyLogsByPhone10[p10]) {
                        batchToPersist.push({ phone10: p10, rawPhone, logs: [] });
                    }
                });

                if (batchToPersist.length > 0) {
                    const { updatedMap, updatedMeta, newLegsAdded } = await mergeAndSaveVoipBatch(
                        cachedReportTelephonyLogsByPhone10,
                        batchToPersist
                    );
                    totalNewLegs += newLegsAdded;
                    cachedReportTelephonyLogsByPhone10 = { ...cachedReportTelephonyLogsByPhone10, ...updatedMap };
                    setTelephonyLogsByPhone10((prev) => ({ ...prev, ...updatedMap }));
                    setVoipMetaByPhone10((prev) => ({ ...prev, ...updatedMeta }));
                }

                setLoadingPhone10Set((prev) => {
                    const next = new Set(prev);
                    chunk.forEach(([p10]) => next.delete(p10));
                    return next;
                });

                completed += chunk.length;
                setBatchAnalyticsProgress({ done: completed, total: queue.length });
            }
        } finally {
            setIsBatchAnalyticsLoading(false);
        }
        return totalNewLegs;
    }, [isBatchAnalyticsLoading]);

    const loadNextVoipBatchAnalytics = useCallback(async () => {
        const target = selectDeltaVoipUsers(voipScopeUsers, voipMetaByPhone10, {
            mode: 'next_batch',
            batchSize: 50,
        });
        await loadUsersPhoneAnalytics(target, false);
    }, [voipScopeUsers, voipMetaByPhone10, loadUsersPhoneAnalytics]);

    const loadAllVoipAnalytics = useCallback(async () => {
        const missing = selectDeltaVoipUsers(voipScopeUsers, voipMetaByPhone10, {
            mode: 'all_missing',
        });
        await loadUsersPhoneAnalytics(missing, false);
    }, [voipScopeUsers, voipMetaByPhone10, loadUsersPhoneAnalytics]);

    const handleCombinedIncrementalUpdate = useCallback(async () => {
        const crmRes = await runIncrementalSync({ forceFull: false, silent: true });
        const deltaVoipTargets = selectDeltaVoipUsers(voipScopeUsers, voipMetaByPhone10, {
            mode: 'delta',
            batchSize: 25,
        });
        let voipNewLegs = 0;
        if (deltaVoipTargets.length > 0) {
            voipNewLegs = await loadUsersPhoneAnalytics(deltaVoipTargets, false);
        }
        if (crmRes) {
            const text = formatDeltaSummaryFa({
                usersAdded: crmRes.delta.usersAdded,
                usersUpdated: crmRes.delta.usersUpdated,
                callLogsAdded: crmRes.delta.callLogsAdded,
                ordersChanged: crmRes.delta.ordersChanged,
                meetingsChanged: crmRes.delta.meetingsChanged,
                journalsChanged: crmRes.delta.journalsChanged,
                voipLegsAdded: voipNewLegs,
                voipPhonesSynced: deltaVoipTargets.length,
                skippedStatic: crmRes.delta.skippedStaticRequests,
            });
            setLastDeltaInfo(text);
            showToast(text, 'success');
        }
    }, [runIncrementalSync, voipScopeUsers, voipMetaByPhone10, loadUsersPhoneAnalytics, formatDeltaSummaryFa]);

    const handleClearReportsCache = useCallback(async () => {
        await clearReportsCache();
        cachedReportTelephonyLogsByPhone10 = {};
        setTelephonyLogsByPhone10({});
        setVoipMetaByPhone10({});
        crmSnapshotRef.current = null;
        setLoadedFromCache(false);
        setLastSyncedMs(null);
        setLastDeltaInfo('کش مرورگر پاک شد — در حال دریافت نسخه تازه...');
        await runIncrementalSync({ forceFull: true, silent: true });
        showToast('کش مرورگر پاک شد و اطلاعات تازه دریافت گردید.', 'success');
    }, [runIncrementalSync]);

    // Auto-load initial VoIP call logs only when cache is already hydrated AND still empty
    useEffect(() => {
        if (
            isCacheHydrated &&
            (activeSubTab === 'callLogs' || activeSubTab === 'missedCalls' || activeSubTab === 'voipAnalytics') &&
            !loading &&
            !hasAutoLoadedVoipRef.current &&
            !isBatchAnalyticsLoading &&
            voipScopeUsers.length > 0 &&
            Object.keys(telephonyLogsByPhone10).length === 0
        ) {
            hasAutoLoadedVoipRef.current = true;
            const initialLimit = (activeSubTab === 'callLogs' || activeSubTab === 'missedCalls') && callLogs.length === 0 ? 40 : 30;
            loadUsersPhoneAnalytics(voipScopeUsers.slice(0, initialLimit), true);
        }
    }, [isCacheHydrated, activeSubTab, loading, isBatchAnalyticsLoading, voipScopeUsers, telephonyLogsByPhone10, callLogs.length, loadUsersPhoneAnalytics]);

    const handleTelephonyLogsLoadedFromModal = useCallback((phoneNumber: string, logs: TelephonyCallLog[]) => {
        const phone10 = normalizePhone10(phoneNumber);
        if (!phone10) return;
        const safeLogs = Array.isArray(logs) ? logs : [];
        mergeAndSaveVoipBatch(cachedReportTelephonyLogsByPhone10, [
            { phone10, rawPhone: phoneNumber, logs: safeLogs },
        ]).then(({ updatedMap, updatedMeta }) => {
            cachedReportTelephonyLogsByPhone10 = { ...cachedReportTelephonyLogsByPhone10, ...updatedMap };
            setTelephonyLogsByPhone10((prev) => ({ ...prev, ...updatedMap }));
            setVoipMetaByPhone10((prev) => ({ ...prev, ...updatedMeta }));
        });
    }, []);

    const handleRefreshJournals = useCallback(async () => {
        setIsRefreshingJournals(true);
        try {
            const res = await getAllSurveyJournals(true);
            setCustomerJournals(res.surveys);
            if (crmSnapshotRef.current) {
                const updatedSnap = { ...crmSnapshotRef.current, customerJournals: res.surveys, updatedAtMs: Date.now() };
                crmSnapshotRef.current = updatedSnap;
                saveReportsCrmSnapshot(updatedSnap);
            }
            showToast(`${res.totalSurveys.toLocaleString('fa-IR')} نظرسنجی از کل دیتابیس بروزرسانی شد`, 'success');
        } catch {
            showToast('خطا در بروزرسانی نظرسنجی‌ها', 'error');
        } finally {
            setIsRefreshingJournals(false);
        }
    }, []);

    const handleViewCustomerDetails = async (
        lead: User,
        initialTab: 'COMBINED_HISTORY' | 'EDIT_LEAD' | 'BEHAVIOR_RATING' | 'SURVEYS' | 'REQUESTS_COMPLAINTS' = 'COMBINED_HISTORY'
    ) => {
        setModalInitialTab(initialTab);
        setIsDetailModalOpen(true);
        setSelectedLead(lead);
        setModalLoading(true);
        setModalError(null);
        setModalMessages([]);
        setModalFullUser(lead);

        try {
            const [historyData, userData] = await Promise.all([
                getLeadHistory(lead.Number).catch(() => []),
                getUserByNumber(lead.Number).catch(() => null),
            ]);
            if (Array.isArray(historyData)) {
                const parseD = (s: string) => new Date(s.replace(' ', 'T')).getTime() || 0;
                setModalMessages([...historyData].sort((a, b) => parseD(a.createdAt) - parseD(b.createdAt)));
            }
            const isValidUserData = Boolean(
                userData &&
                (userData.id || userData.Number || userData.FullName) &&
                !(userData as any).webhookUrl &&
                !(userData as any).headers
            );
            setModalFullUser(isValidUserData ? { ...lead, ...userData } : lead);
        } finally {
            setModalLoading(false);
        }
    };

    const handleSendModalMessage = async (message: string, type: 'SMS' | 'WHATSAPP' | 'BALE', botId?: number) => {
        const target = modalFullUser || selectedLead;
        if (!target) return;
        try {
            if (type === 'SMS') await sendSMS(target.Number, message);
            else if (type === 'WHATSAPP') await sendMessage(target.Number, message);
            else if (type === 'BALE') await sendBaleMessage(target.Number, message, botId || 1941315571);
            await createCustomerJournal({
                userId: target.id,
                author: loggedInUser?.full_name || (loggedInUser as any)?.FullName || 'کارشناس',
                content: `💬 پیام (${type}) ارسال شد:\n${message}`,
            }).catch(() => {});
            showToast('پیام با موفقیت ارسال شد', 'success');
        } catch {
            showToast('خطا در ارسال پیام', 'error');
        }
    };

    const handleModalStatusChange = async (userId: number, newStatus: LeadStatus) => {
        const target = users.find((u) => u.id === userId);
        if (!target) return;
        try {
            const updated = await updateUser(userId, { ...target, leadStatus: newStatus });
            setUsers((prev) => {
                const nextUsers = prev.map((u) => (u.id === userId ? { ...u, ...updated, leadStatus: newStatus } : u));
                if (crmSnapshotRef.current) {
                    const nextSnap = { ...crmSnapshotRef.current, users: nextUsers, updatedAtMs: Date.now() };
                    crmSnapshotRef.current = nextSnap;
                    saveReportsCrmSnapshot(nextSnap);
                }
                return nextUsers;
            });
            setModalFullUser((prev) => (prev && prev.id === userId ? { ...prev, ...updated, leadStatus: newStatus } : prev));
            setSelectedLead((prev) => (prev && prev.id === userId ? { ...prev, ...updated, leadStatus: newStatus } : prev));
            showToast('وضعیت سرنخ بروزرسانی شد', 'success');
        } catch {
            showToast('خطا در تغییر وضعیت سرنخ', 'error');
        }
    };

    // Calculate KPI Stats
    const kpiStats = useMemo(() => {
        const now = moment().locale('fa');
        const todayStart = now.clone().startOf('day').valueOf();
        const weekStart = now.clone().subtract(6, 'days').startOf('day').valueOf();
        const month28Start = now.clone().subtract(27, 'days').startOf('day').valueOf();

        const dailyLeads: User[] = [];
        const weeklyLeads: User[] = [];
        const month28Leads: User[] = [];

        users.forEach((u) => {
            const ms = parseFlexibleDateMs(u.RegisterTime || u.createdAt);
            if (ms !== null) {
                if (ms >= todayStart) dailyLeads.push(u);
                if (ms >= weekStart) weeklyLeads.push(u);
                if (ms >= month28Start) month28Leads.push(u);
            }
        });

        const dailyCalls: NormalizedReportCallLog[] = [];
        const weeklyCalls: NormalizedReportCallLog[] = [];
        const month28Calls: NormalizedReportCallLog[] = [];

        normalizedCallLogs.forEach((c) => {
            if (c.timestampMs !== null) {
                if (c.timestampMs >= todayStart) dailyCalls.push(c);
                if (c.timestampMs >= weekStart) weeklyCalls.push(c);
                if (c.timestampMs >= month28Start) month28Calls.push(c);
            }
        });

        const getCallsStats = (logsList: NormalizedReportCallLog[]) => {
            const total = logsList.length;
            const answered = logsList.filter((c) => c.isAnswered).length;
            const newCalls = logsList.filter((c) => c.isNew).length;
            const outbound = logsList.filter((c) => c.callType === 'OUTBOUND').length;
            const inbound = logsList.filter((c) => c.callType === 'INBOUND').length;
            return { total, answered, newCalls, outbound, inbound };
        };

        const getStatusCounts = (leadsList: User[]) => {
            const counts: Record<string, number> = {
                [LeadStatus.NEW]: 0,
                [LeadStatus.CONTACTED]: 0,
                [LeadStatus.MEETING]: 0,
                [LeadStatus.NEGOTIATION]: 0,
                [LeadStatus.WON]: 0,
                [LeadStatus.LOST]: 0,
                [LeadStatus.NO_ANSWER]: 0,
            };
            leadsList.forEach((u) => {
                const status = u.leadStatus || LeadStatus.NEW;
                if (counts[status] !== undefined) {
                    counts[status]++;
                }
            });
            return counts;
        };

        return {
            daily: {
                count: dailyLeads.length,
                status: getStatusCounts(dailyLeads),
                calls: getCallsStats(dailyCalls)
            },
            weekly: {
                count: weeklyLeads.length,
                status: getStatusCounts(weeklyLeads),
                calls: getCallsStats(weeklyCalls)
            },
            month28: {
                count: month28Leads.length,
                status: getStatusCounts(month28Leads),
                calls: getCallsStats(month28Calls)
            },
            funnel: getStatusCounts(users),
            allCalls: getCallsStats(dateFilteredCallLogs),
            meetingsCount: dateFilteredMeetings.length,
            journalsCount: dateFilteredJournals.length
        };
    }, [users, normalizedCallLogs, dateFilteredCallLogs, dateFilteredMeetings, dateFilteredJournals]);

    // --- Filter Users based on Date ---
    const filteredUsers = useMemo(() => {
        return users.filter(u => {
            const dateStr = u.RegisterTime || u.createdAt;
            if (!dateStr) return false;

            const ms = parseFlexibleDateMs(dateStr);
            if (ms === null) return false;

            if (reportsDateRange) {
                if (reportsDateRange.startMs !== null && ms < reportsDateRange.startMs) return false;
                if (reportsDateRange.endMs !== null && ms > reportsDateRange.endMs) return false;
                return true;
            }

            return true;
        });
    }, [users, reportsDateRange]);

    // --- Process Data for Reference (Source) Distribution ---
    const referenceStats = useMemo(() => {
        const counts: Record<string, number> = {};
        filteredUsers.forEach(user => {
            let ref = user.reference ? user.reference.trim() : '';
            if (!ref || ref === '-' || ref === 'undefined' || ref === 'null') {
                ref = 'نامشخص';
            }
            if (ref === 'صفحه شرایط' || ref === 'صفحه خام شرایط' || ref === 'سایت') {
                ref = 'سایت و لندینگ‌پیج';
            }
            counts[ref] = (counts[ref] || 0) + 1;
        });
        return Object.entries(counts)
            .map(([name, count]) => ({ name, value: count }))
            .sort((a, b) => b.value - a.value);
    }, [filteredUsers]);

    const ticketsSlaSummary = useMemo(
        () => analyzeTicketsSla(getCustomerTickets()),
        [ticketsRevision]
    );

    const channelAttributionReport = useMemo(
        () => analyzeChannelSalesAttribution(filteredUsers, orders, campaigns, getAdChannels()),
        [filteredUsers, orders, campaigns, channelsRevision]
    );

    // --- Dynamic Synchronous Report Text Generator ---
    const getReportTextForPeriod = (
        period: 'today' | 'week' | '28days' | 'custom' | 'all',
        title = reportTitle,
        signature = reportSignature,
        customNote = reportCustomNote,
        incDetails = includeDetails,
        incSources = includeSources,
        incMetrics = includeMetrics
    ) => {
        const nowStr = moment().locale('fa').format('YYYY/MM/DD HH:mm');
        let dateLabel = '';
        let targetStats: { count: number; status: Record<string, number>; calls?: { total: number; answered: number; newCalls: number; outbound: number; inbound: number; } } = kpiStats.daily;

        const getStatusCounts = (leadsList: User[]) => {
            const counts: Record<string, number> = {
                [LeadStatus.NEW]: 0,
                [LeadStatus.CONTACTED]: 0,
                [LeadStatus.MEETING]: 0,
                [LeadStatus.NEGOTIATION]: 0,
                [LeadStatus.WON]: 0,
                [LeadStatus.LOST]: 0,
                [LeadStatus.NO_ANSWER]: 0,
            };
            leadsList.forEach(u => {
                const status = u.leadStatus || LeadStatus.NEW;
                if (counts[status] !== undefined) counts[status]++;
            });
            return counts;
        };

        if (useCustomRange || period === 'custom') {
            dateLabel = `بازه دلخواه (${customStartYear}/${customStartMonth}/${customStartDay} تا ${customEndYear}/${customEndMonth}/${customEndDay})`;
            targetStats = {
                count: filteredUsers.length,
                status: getStatusCounts(filteredUsers)
            };
        } else if (period === 'today') {
            dateLabel = `امروز (${nowStr})`;
            targetStats = kpiStats.daily;
        } else if (period === 'week') {
            dateLabel = '۷ روز اخیر';
            targetStats = kpiStats.weekly;
        } else if (period === '28days') {
            dateLabel = '۲۸ روز اخیر';
            targetStats = kpiStats.month28;
        } else {
            dateLabel = 'کل دوره';
            targetStats = {
                count: users.length,
                status: getStatusCounts(users)
            };
        }

        const count = targetStats.count;
        const status = targetStats.status;

        let text = `📊 *${title}* 📊\n📅 دوره گزارش: ${dateLabel}\n⚡ تعداد کل سرنخ‌های ورودی: ${count.toLocaleString('fa-IR')} سرنخ\n`;

        if (customNote.trim()) {
            text += `\n📝 *یادداشت مدیر:* \n${customNote}\n`;
        }

        if (incDetails) {
            text += `\n---\n🔍 *تفکیک وضعیت سرنخ‌ها:*
🆕 جدید: ${status[LeadStatus.NEW].toLocaleString('fa-IR')}
📞 تماس گرفته شده: ${status[LeadStatus.CONTACTED].toLocaleString('fa-IR')}
👥 جلسه حضوری: ${status[LeadStatus.MEETING].toLocaleString('fa-IR')}
💬 در حال مذاکره: ${status[LeadStatus.NEGOTIATION].toLocaleString('fa-IR')}
🎉 موفق (خرید): ${status[LeadStatus.WON].toLocaleString('fa-IR')}
❌ ناموفق: ${status[LeadStatus.LOST].toLocaleString('fa-IR')}
☎️ پاسخ نداد: ${status[LeadStatus.NO_ANSWER].toLocaleString('fa-IR')}\n`;
        }

        if (incMetrics) {
            const contactedTotal = count - (status[LeadStatus.NEW] || 0);
            const contactRate = count > 0 ? (((count - (status[LeadStatus.NEW] || 0)) / count) * 100).toFixed(1) : '0';
            const meetingRate = contactedTotal > 0 ? ((( (status[LeadStatus.MEETING] || 0) + (status[LeadStatus.NEGOTIATION] || 0) + (status[LeadStatus.WON] || 0) ) / contactedTotal) * 100).toFixed(1) : '0';
            const winRate = count > 0 ? (((status[LeadStatus.WON] || 0) / count) * 100).toFixed(1) : '0';

            text += `\n---\n📈 *شاخص‌های کلیدی عملکرد:*
🎯 نرخ تماس اولیه: ${contactRate}%
👥 نرخ تبدیل به جلسه: ${meetingRate}%
✅ نرخ موفقیت نهایی: ${winRate}%\n`;
        }

        if (incSources && referenceStats.length > 0) {
            text += `\n---\n📣 *کانال‌های ورودی اصلی:* \n`;
            referenceStats.slice(0, 3).forEach((src, sIdx) => {
                text += `${sIdx + 1}. ${src.name}: ${src.value.toLocaleString('fa-IR')} سرنخ\n`;
            });
        }

        text += `\n---\n${signature}`;
        return text;
    };

    // --- Memoized Live Preview Text ---
    const generatedReportText = useMemo(() => {
        return getReportTextForPeriod(previewPeriod);
    }, [
        previewPeriod, useCustomRange, customStartYear, customStartMonth, customStartDay,
        customEndYear, customEndMonth, customEndDay, reportTitle, reportSignature,
        reportCustomNote, includeDetails, includeSources, includeMetrics, kpiStats, users,
        filteredUsers, referenceStats
    ]);

    // --- Standard Industry KPIs ---
    const extendedKpis = useMemo(() => {
        const total = filteredUsers.length;
        if (total === 0) {
            return {
                contactRate: '0',
                meetingRate: '0',
                winRate: '0',
                noAnswerRate: '0',
                activePipelineRate: '0',
                topSource: '---',
                topSourceCount: 0,
            };
        }

        const newLeads = filteredUsers.filter(u => (u.leadStatus || LeadStatus.NEW) === LeadStatus.NEW).length;
        const contacted = filteredUsers.filter(u => (u.leadStatus || LeadStatus.NEW) === LeadStatus.CONTACTED).length;
        const noAnswer = filteredUsers.filter(u => (u.leadStatus || LeadStatus.NEW) === LeadStatus.NO_ANSWER).length;
        const meeting = filteredUsers.filter(u => (u.leadStatus || LeadStatus.NEW) === LeadStatus.MEETING).length;
        const negotiation = filteredUsers.filter(u => (u.leadStatus || LeadStatus.NEW) === LeadStatus.NEGOTIATION).length;
        const won = filteredUsers.filter(u => (u.leadStatus || LeadStatus.NEW) === LeadStatus.WON).length;

        const contactedTotal = total - newLeads;
        const contactRate = total > 0 ? (((total - newLeads) / total) * 100).toFixed(1) : '0';
        const meetingRate = contactedTotal > 0 ? (((meeting + negotiation + won) / contactedTotal) * 100).toFixed(1) : '0';
        const winRate = total > 0 ? ((won / total) * 100).toFixed(1) : '0';
        const noAnswerRate = total > 0 ? ((noAnswer / total) * 100).toFixed(1) : '0';
        const activePipelineRate = total > 0 ? (((contacted + meeting + negotiation) / total) * 100).toFixed(1) : '0';

        // Top reference source
        const sourceCounts: Record<string, number> = {};
        filteredUsers.forEach(u => {
            let ref = u.reference ? u.reference.trim() : 'نامشخص';
            if (!ref || ref === '-' || ref === 'undefined' || ref === 'null') ref = 'نامشخص';
            if (ref === 'صفحه شرایط' || ref === 'صفحه خام شرایط' || ref === 'سایت') ref = 'سایت و لندینگ‌پیج';
            sourceCounts[ref] = (sourceCounts[ref] || 0) + 1;
        });

        let topSource = '---';
        let topSourceCount = 0;
        Object.entries(sourceCounts).forEach(([src, count]) => {
            if (count > topSourceCount && src !== 'نامشخص') {
                topSource = src;
                topSourceCount = count;
            }
        });

        return {
            contactRate,
            meetingRate,
            winRate,
            noAnswerRate,
            activePipelineRate,
            topSource,
            topSourceCount
        };
    }, [filteredUsers]);

    // --- Process Data for Registration Trend ---
    const dailyRegistrations = useMemo(() => {
        const counts: Record<string, number> = {};
        let chartData: { date: string, label: string, count: number }[] = [];

        if (selectedMonth !== 'all') {
            const monthIndex = parseInt(selectedMonth);
            const currentYear = moment().jYear();
            const daysInMonth = moment.jDaysInMonth(currentYear, monthIndex);

            for (let i = 1; i <= daysInMonth; i++) counts[i] = 0;

            filteredUsers.forEach(user => {
                const dateStr = user.RegisterTime || user.createdAt;
                if (!dateStr) return;
                try {
                    const d = moment(dateStr.replace(' ', 'T')).locale('fa').jDate();
                    if (counts[d] !== undefined) counts[d]++;
                } catch(e) {}
            });

            chartData = Object.keys(counts).map(day => ({
                date: day,
                label: `${day} ${PERSIAN_MONTHS[monthIndex]}`,
                count: counts[day]
            })).sort((a, b) => parseInt(a.date) - parseInt(b.date));

        } else if (timeRange === 'today') {
             chartData = [{
                 date: moment().format('YYYY-MM-DD'),
                 label: 'امروز',
                 count: filteredUsers.length
             }];
        } else {
            let daysToShow = 14;
            if (timeRange === 'week') daysToShow = 7;
            if (timeRange === '28days') daysToShow = 28;

            const today = new Date();
            const dates = Array.from({ length: daysToShow }, (_, i) => {
                const d = new Date();
                d.setDate(today.getDate() - ((daysToShow - 1) - i)); 
                return d.toISOString().split('T')[0];
            });

            dates.forEach(date => counts[date] = 0);

            filteredUsers.forEach(user => {
                try {
                    const dateStr = (user.RegisterTime || user.createdAt || '').replace(' ', 'T').split('T')[0];
                    if (counts[dateStr] !== undefined) counts[dateStr]++;
                } catch (e) {}
            });

            chartData = dates.map(date => {
                const label = new Intl.DateTimeFormat('fa-IR', { month: 'numeric', day: 'numeric' }).format(new Date(date));
                return { date, label, count: counts[date] };
            });
        }

        return chartData;
    }, [filteredUsers, selectedMonth, timeRange]);

    // --- Process Data for Car Demand ---
    const carDemand = useMemo(() => {
        const counts: Record<string, number> = {};
        cars.forEach(car => { counts[car.name] = 0; });
        
        filteredUsers.forEach(user => {
            const userCar = user.CarModel ? user.CarModel.trim() : '';
            if (userCar && counts.hasOwnProperty(userCar)) {
                counts[userCar]++;
            }
        });

        return Object.entries(counts)
            .map(([name, count]) => ({ name, value: count }))
            .filter(item => item.value > 0)
            .sort((a, b) => b.value - a.value)
            .slice(0, 8); // Top 8
    }, [filteredUsers, cars]);

    // --- Process Data for Province Distribution ---
    const provinceStats = useMemo(() => {
        const counts: Record<string, number> = {};
        filteredUsers.forEach(user => {
            let pname = user.Province?.trim();
            if (!pname || pname === '-' || pname === 'undefined') pname = 'نامشخص';
            counts[pname] = (counts[pname] || 0) + 1;
        });
        return Object.entries(counts)
            .map(([name, count]) => ({ name, value: count }))
            .sort((a, b) => b.value - a.value)
            .slice(0, 10); // Top 10
    }, [filteredUsers]);

    // --- Order Stats ---
    const orderStats = useMemo(() => {
        const completed = orders.filter(o => o.status === OrderStatus.COMPLETED).length;
        const totalValue = orders
            .filter(o => o.status === OrderStatus.COMPLETED)
            .reduce((sum, o) => sum + (o.finalPrice || o.proposedPrice || 0), 0);
        
        return {
            completed,
            totalValue,
            conversionRate: filteredUsers.length > 0 ? ((completed / filteredUsers.length) * 100).toFixed(1) : '0'
        };
    }, [orders, filteredUsers]);

    // --- Summary Stats ---
    const stats = useMemo(() => {
        const isFiltered = selectedMonth !== 'all' || selectedDay !== 'all' || timeRange !== 'all';
        const todayStr = new Date().toISOString().split('T')[0];
        let todayCount = 0;
        
        filteredUsers.forEach(user => {
            const dateStr = (user.RegisterTime || user.createdAt || '').replace(' ', 'T').split('T')[0];
            if (dateStr === todayStr) todayCount++;
        });

        const activeProvincesCount = new Set(filteredUsers.map(u => u.Province?.trim()).filter(p => p && p !== '-' && p !== 'undefined')).size;

        return {
            totalUsers: filteredUsers.length,
            todayRegistrations: todayCount,
            topCar: carDemand.length > 0 ? carDemand[0].name : '---',
            activeProvinces: activeProvincesCount,
            isFiltered
        };
    }, [filteredUsers, carDemand, selectedMonth, selectedDay, timeRange]);

    if (loading) return <div className="flex justify-center items-center h-96"><Spinner /></div>;
    if (error) return <p className="text-center text-red-500 mt-10">{error}</p>;

    const CustomTooltip = ({ active, payload, label }: any) => {
        if (active && payload && payload.length) {
            return (
                <div className="bg-slate-800 text-white p-3 rounded-xl shadow-xl border border-slate-700 text-xs font-bold">
                    <p className="mb-1 text-slate-300">{label}</p>
                    {payload.map((entry: any, index: number) => (
                        <p key={index} style={{ color: entry.color || entry.fill }}>
                            {entry.name}: {entry.value.toLocaleString('fa-IR')}
                        </p>
                    ))}
                </div>
            );
        }
        return null;
    };

    return (
        <div className="animate-fade-in pb-20 space-y-8 relative">
            {/* Header */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6">
                <div className="flex items-center gap-3">
                    <div className="p-3 bg-indigo-100 dark:bg-indigo-900/30 rounded-2xl text-indigo-600 dark:text-indigo-400">
                        <ChartBar className="w-8 h-8" />
                    </div>
                    <div>
                        <h2 className="text-3xl font-black text-slate-800 dark:text-white">گزارشات تحلیلی و KPI</h2>
                        <p className="text-sm font-bold text-slate-500 dark:text-slate-400 mt-1">نمای کلی عملکرد، شاخص‌های کلیدی و قیف فروش تیم</p>
                    </div>
                </div>

                {/* Sub-tab selection */}
                <div className="flex flex-wrap bg-slate-100 dark:bg-slate-800 p-1 rounded-xl self-start gap-1">
                    <button
                        onClick={() => setActiveSubTab('staffPerformance')}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            activeSubTab === 'staffPerformance'
                            ? 'bg-gradient-to-r from-amber-500 to-indigo-600 text-white shadow-md'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                    >
                        <Trophy className="w-4 h-4 text-amber-300" />
                        عملکرد و رتبه‌بندی کارمندان 🏆
                    </button>
                    <button
                        onClick={() => setActiveSubTab('kpis')}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            activeSubTab === 'kpis'
                            ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                    >
                        <Award className="w-4 h-4" />
                        شاخص‌های کلیدی (KPI)
                    </button>
                    <button
                        onClick={() => setActiveSubTab('analytics')}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            activeSubTab === 'analytics'
                            ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                    >
                        <BarChart3 className="w-4 h-4" />
                        نمودارها و تحلیل عمومی
                    </button>
                    <button
                        onClick={() => setActiveSubTab('meetings')}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            activeSubTab === 'meetings'
                            ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                    >
                        <Users className="w-4 h-4" />
                        گزارش ملاقات‌ها
                    </button>
                    <button
                        onClick={() => setActiveSubTab('operatorScores')}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            activeSubTab === 'operatorScores'
                            ? 'bg-sky-600 text-white shadow-md'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                    >
                        <PhoneCall className="w-4 h-4 text-sky-400" />
                        آمار پاسخگویی اپراتورها 📞
                    </button>
                    <button
                        onClick={() => setActiveSubTab('voipAnalytics')}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            activeSubTab === 'voipAnalytics'
                            ? 'bg-indigo-600 text-white shadow-md'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                    >
                        <Headphones className="w-4 h-4" />
                        تحلیل مکالمات مشتریان (VoIP)
                    </button>
                    <button
                        onClick={() => setActiveSubTab('recordings')}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            activeSubTab === 'recordings'
                            ? 'bg-sky-600 text-white shadow-md'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                    >
                        <AudioLines className="w-4 h-4" />
                        ضبط و تحلیل مکالمات
                    </button>
                    <button
                        onClick={() => setActiveSubTab('surveyReport')}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            activeSubTab === 'surveyReport'
                            ? 'bg-teal-600 text-white shadow-md'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                    >
                        <ClipboardCheck className="w-4 h-4" />
                        گزارش جامع نظرسنجی
                    </button>
                    <button
                        onClick={() => setActiveSubTab('callLogs')}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            activeSubTab === 'callLogs'
                            ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                    >
                        <Phone className="w-4 h-4" />
                        گزارش تماس‌ها
                    </button>
                    <button
                        onClick={() => setActiveSubTab('missedCalls')}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            activeSubTab === 'missedCalls'
                            ? 'bg-rose-600 text-white shadow-md'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                    >
                        <PhoneMissed className="w-4 h-4" />
                        <span>تماس‌های بی‌پاسخ</span>
                        {kpiStats.allCalls.newCalls > 0 && (
                            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                                activeSubTab === 'missedCalls'
                                    ? 'bg-white/20 text-white'
                                    : 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300'
                            }`}>
                                {kpiStats.allCalls.newCalls.toLocaleString('fa-IR')}
                            </span>
                        )}
                    </button>
                    <button
                        onClick={() => setActiveSubTab('complaintsSla')}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                            activeSubTab === 'complaintsSla'
                            ? 'bg-amber-600 text-white shadow-md'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                    >
                        <MessageSquareWarning className="w-4 h-4" />
                        <span>شکایات و تأخیر رسیدگی</span>
                        {(ticketsSlaSummary.overdueOpenCount > 0 || ticketsSlaSummary.openCount > 0) && (
                            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                                activeSubTab === 'complaintsSla'
                                    ? 'bg-white/20 text-white'
                                    : ticketsSlaSummary.overdueOpenCount > 0
                                    ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300'
                                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                            }`}>
                                {(ticketsSlaSummary.overdueOpenCount > 0 ? ticketsSlaSummary.overdueOpenCount : ticketsSlaSummary.openCount).toLocaleString('fa-IR')}
                            </span>
                        )}
                    </button>
                </div>
            </div>

            {/* Browser Cache & Incremental Delta-Sync Bar */}
            <div className="bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-3 flex-wrap">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-black bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        <Database className="w-3.5 h-3.5" />
                        <span>{loadedFromCache ? 'کش مرورگر فعال (IndexedDB)' : 'کش ذخیره شد'}</span>
                    </div>
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        {users.length.toLocaleString('fa-IR')} سرنخ CRM •{' '}
                        {Object.keys(telephonyLogsByPhone10).length.toLocaleString('fa-IR')} پرونده VoIP •{' '}
                        {normalizedCallLogs.length.toLocaleString('fa-IR')} تماس
                    </span>
                    {lastSyncedMs && (
                        <span className="text-[10px] font-mono text-slate-400">
                            آخرین بروزرسانی: {new Date(lastSyncedMs).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                    )}
                    {lastDeltaInfo && (
                        <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40 px-2 py-0.5 rounded-lg">
                            {lastDeltaInfo}
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        type="button"
                        onClick={handleCombinedIncrementalUpdate}
                        disabled={isIncrementalSyncing || isBatchAnalyticsLoading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-black transition disabled:opacity-50 shadow-xs cursor-pointer"
                        title="فقط تغییرات جدید سرنخ‌ها و تماس‌های VoIP تغییریافته را از سرور دریافت و به کش اضافه می‌کند"
                    >
                        {isIncrementalSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                        <span>{isIncrementalSyncing ? 'در حال دریافت تغییرات...' : 'بروزرسانی تغییرات جدید'}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => runIncrementalSync({ forceFull: true, silent: false })}
                        disabled={isIncrementalSyncing}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-[11px] font-bold transition disabled:opacity-50 cursor-pointer"
                        title="همگام‌سازی کامل تمام رکوردها با سرور"
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>بازسازی کامل کش</span>
                    </button>
                    <button
                        type="button"
                        onClick={handleClearReportsCache}
                        disabled={isIncrementalSyncing}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 border border-rose-200 dark:border-rose-800 text-[11px] font-bold transition disabled:opacity-50 cursor-pointer"
                        title="حذف کش ذخیره شده در مرورگر"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>پاک کردن کش</span>
                    </button>
                </div>
            </div>

            {/* Dedicated Operator Call Scores Dashboard Tab */}
            {activeSubTab === 'operatorScores' && (
                <OperatorCallScoresPage />
            )}

            {/* Dedicated Navatel Call Recordings, Local/API STT & AI Analysis Tab */}
            {activeSubTab === 'recordings' && (
                <NavatelRecordingsPanel onNotify={showToast} />
            )}

            {/* Dedicated VoIP Customer Call Analytics Tab (Moved from CRM) */}
            {activeSubTab === 'voipAnalytics' && (
                <div className="space-y-4">
                    {serverVoipSummary && (
                        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3 bg-white dark:bg-slate-800 p-4 rounded-[24px] border border-slate-100 dark:border-slate-700 shadow-sm">
                            <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/30">
                                <p className="text-[10px] font-bold text-slate-500">کل رکوردهای VoIP دیتابیس</p>
                                <p className="text-lg font-black font-mono text-sky-700 dark:text-sky-300">{serverVoipSummary.totals.totalLegs.toLocaleString('fa-IR')}</p>
                            </div>
                            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30">
                                <p className="text-[10px] font-bold text-slate-500">پاسخ داده شده</p>
                                <p className="text-lg font-black font-mono text-emerald-700 dark:text-emerald-300">{serverVoipSummary.totals.answeredCalls.toLocaleString('fa-IR')}</p>
                            </div>
                            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30">
                                <p className="text-[10px] font-bold text-slate-500">بی‌پاسخ</p>
                                <p className="text-lg font-black font-mono text-rose-700 dark:text-rose-300">{serverVoipSummary.totals.unansweredCalls.toLocaleString('fa-IR')}</p>
                            </div>
                            <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30">
                                <p className="text-[10px] font-bold text-slate-500">مجموع مکالمه</p>
                                <p className="text-lg font-black font-mono text-indigo-700 dark:text-indigo-300">{Math.round(serverVoipSummary.totals.totalTalkSeconds / 3600).toLocaleString('fa-IR')} ساعت</p>
                            </div>
                            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30">
                                <p className="text-[10px] font-bold text-slate-500">میانگین انتظار</p>
                                <p className="text-lg font-black font-mono text-amber-700 dark:text-amber-300">{serverVoipSummary.totals.avgWaitSeconds.toLocaleString('fa-IR')} ثانیه</p>
                            </div>
                            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/50">
                                <p className="text-[10px] font-bold text-slate-500">ورودی / خروجی</p>
                                <p className="text-sm font-black font-mono text-slate-700 dark:text-slate-200">
                                    {serverVoipSummary.totals.inboundCalls.toLocaleString('fa-IR')} / {serverVoipSummary.totals.outboundCalls.toLocaleString('fa-IR')}
                                </p>
                            </div>
                        </div>
                    )}
                <CustomerCallAnalyticsPanel
                    users={voipTableUsers}
                    allFilteredUsers={voipScopeUsers}
                    analyticsByPhone10={callAnalyticsByPhone10}
                    telephonyLogsByPhone10={telephonyLogsByPhone10}
                    crmCallLogs={callLogs}
                    loadingPhone10Set={loadingPhone10Set}
                    isBatchLoading={isBatchAnalyticsLoading}
                    batchProgress={batchAnalyticsProgress}
                    onLoadPageAnalytics={loadNextVoipBatchAnalytics}
                    onLoadAllFilteredAnalytics={loadAllVoipAnalytics}
                    onLoadSingleAnalytics={loadSinglePhoneAnalytics}
                    onViewCustomerDetails={handleViewCustomerDetails}
                    staffUsers={staffUsers}
                    datePreset={voipDatePreset}
                    dateFrom={voipDateFrom}
                    dateTo={voipDateTo}
                    activeDateRangeLabel={voipDateRange?.label}
                    onDateFilterChange={(patch) => {
                        setVoipDatePreset(patch.datePreset);
                        if (patch.dateFrom !== undefined) setVoipDateFrom(patch.dateFrom);
                        if (patch.dateTo !== undefined) setVoipDateTo(patch.dateTo);
                    }}
                    onAliasesChanged={() => setAliasRevision((v) => v + 1)}
                    initialViewMode="responders"
                />
                </div>
            )}

            {/* Global Date Filters Card (shown for general KPIs, analytics, meetings, callLogs) */}
            {activeSubTab !== 'staffPerformance' && activeSubTab !== 'operatorScores' && activeSubTab !== 'voipAnalytics' && activeSubTab !== 'recordings' && activeSubTab !== 'complaintsSla' && (

            <motion.div 
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white dark:bg-slate-800 p-5 rounded-[24px] shadow-sm border border-slate-100 dark:border-slate-700/60"
            >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-2">
                        <Filter className="w-5 h-5 text-indigo-500" />
                        <div>
                            <h4 className="text-sm font-black text-slate-800 dark:text-white">بازه زمانی گزارش و شاخص‌های KPI</h4>
                            <p className="text-[10px] text-slate-400 dark:text-slate-500 font-bold">یک بازه پیش‌فرض یا تاریخ دلخواه شمسی را جهت فیلتر پویای کل آمار انتخاب نمایید.</p>
                        </div>
                    </div>
                    
                    <div className="flex flex-wrap items-center gap-2">
                        {/* Quick Presets */}
                        <div className="flex bg-slate-100 dark:bg-slate-900/60 p-1 rounded-xl">
                            {[
                                { id: 'all', label: 'کل دوره' },
                                { id: 'today', label: 'امروز' },
                                { id: 'week', label: 'هفته اخیر' },
                                { id: '28days', label: '۲۸ روز اخیر' }
                            ].map(range => (
                                <button 
                                    key={range.id}
                                    onClick={() => {
                                        handleTimeRangeChange(range.id as TimeRange);
                                        setUseCustomRange(false);
                                    }}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${(!useCustomRange && timeRange === range.id) ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'}`}
                                >
                                    {range.label}
                                </button>
                            ))}
                            <button
                                onClick={() => setUseCustomRange(true)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${useCustomRange ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'}`}
                            >
                                📅 تاریخ دلخواه شمسی
                            </button>
                        </div>
                    </div>
                </div>

                {/* Custom Persian Date Range Pickers */}
                {useCustomRange && (
                    <motion.div 
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-700/60 grid grid-cols-1 md:grid-cols-2 gap-4"
                    >
                        {/* Start Date */}
                        <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-2">
                            <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 block">شروع دوره گزارش:</span>
                            <div className="grid grid-cols-3 gap-2">
                                {/* Day */}
                                <div className="space-y-1">
                                    <label className="text-[9px] text-slate-400 font-bold block">روز</label>
                                    <select 
                                        value={customStartDay} 
                                        onChange={(e) => setCustomStartDay(e.target.value)}
                                        className="w-full px-2 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
                                    >
                                        {Array.from({ length: 31 }, (_, i) => (i + 1).toString().padStart(2, '0')).map(d => (
                                            <option key={d} value={d}>{d}</option>
                                        ))}
                                    </select>
                                </div>
                                {/* Month */}
                                <div className="space-y-1">
                                    <label className="text-[9px] text-slate-400 font-bold block">ماه</label>
                                    <select 
                                        value={customStartMonth} 
                                        onChange={(e) => setCustomStartMonth(e.target.value)}
                                        className="w-full px-2 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
                                    >
                                        {PERSIAN_MONTHS.map((m, idx) => {
                                            const mVal = (idx + 1).toString().padStart(2, '0');
                                            return <option key={mVal} value={mVal}>{m}</option>;
                                        })}
                                    </select>
                                </div>
                                {/* Year */}
                                <div className="space-y-1">
                                    <label className="text-[9px] text-slate-400 font-bold block">سال</label>
                                    <select 
                                        value={customStartYear} 
                                        onChange={(e) => setCustomStartYear(e.target.value)}
                                        className="w-full px-2 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
                                    >
                                        <option value="1404">۱۴۰۴</option>
                                        <option value="1405">۱۴۰۵</option>
                                        <option value="1406">۱۴۰۶</option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        {/* End Date */}
                        <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-2">
                            <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 block">پایان دوره گزارش:</span>
                            <div className="grid grid-cols-3 gap-2">
                                {/* Day */}
                                <div className="space-y-1">
                                    <label className="text-[9px] text-slate-400 font-bold block">روز</label>
                                    <select 
                                        value={customEndDay} 
                                        onChange={(e) => setCustomEndDay(e.target.value)}
                                        className="w-full px-2 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
                                    >
                                        {Array.from({ length: 31 }, (_, i) => (i + 1).toString().padStart(2, '0')).map(d => (
                                            <option key={d} value={d}>{d}</option>
                                        ))}
                                    </select>
                                </div>
                                {/* Month */}
                                <div className="space-y-1">
                                    <label className="text-[9px] text-slate-400 font-bold block">ماه</label>
                                    <select 
                                        value={customEndMonth} 
                                        onChange={(e) => setCustomEndMonth(e.target.value)}
                                        className="w-full px-2 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
                                    >
                                        {PERSIAN_MONTHS.map((m, idx) => {
                                            const mVal = (idx + 1).toString().padStart(2, '0');
                                            return <option key={mVal} value={mVal}>{m}</option>;
                                        })}
                                    </select>
                                </div>
                                {/* Year */}
                                <div className="space-y-1">
                                    <label className="text-[9px] text-slate-400 font-bold block">سال</label>
                                    <select 
                                        value={customEndYear} 
                                        onChange={(e) => setCustomEndYear(e.target.value)}
                                        className="w-full px-2 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
                                    >
                                        <option value="1404">۱۴۰۴</option>
                                        <option value="1405">۱۴۰۵</option>
                                        <option value="1406">۱۴۰۶</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                    </motion.div>
                )}
            </motion.div>
            )}

            {/* Render conditional views */}
            {activeSubTab === 'staffPerformance' && (
                <StaffPerformanceReport
                    users={users}
                    orders={orders}
                    callLogs={effectiveCallLogsForStaff}
                    meetings={meetings}
                    customerJournals={customerJournals}
                    staffUsers={staffUsers}
                    showToast={showToast}
                />
            )}

            {activeSubTab === 'kpis' && (
                <div className="space-y-8">
                    {/* KPI Quick Action Banner */}
                    <motion.div 
                        initial={{ opacity: 0, y: 15 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 p-6 rounded-[32px] text-white flex flex-col sm:flex-row justify-between items-center gap-4 shadow-xl shadow-indigo-500/15"
                    >
                        <div className="space-y-1 text-center sm:text-right">
                            <h3 className="text-lg font-black flex items-center gap-2 justify-center sm:justify-start">
                                <FileText className="w-5 h-5" />
                                کپی گزارش هوشمند عملکرد فروش
                            </h3>
                            <p className="text-xs text-indigo-50/90 font-medium">
                                اطلاعات و وضعیت سرنخ‌ها را در قالب متنی زیبا و ایموجی‌دار کپی کنید و در بله، واتساپ یا تلگرام ارسال کنید.
                            </p>
                        </div>
                        <button
                            onClick={() => handleCopyReport('all')}
                            className="bg-white text-indigo-600 hover:bg-indigo-50 px-5 py-2.5 rounded-2xl text-xs font-black shadow-lg transition-all flex items-center gap-2 shrink-0 active:scale-95"
                        >
                            <Copy className="w-4 h-4" />
                            کپی گزارش جامع KPI 📊
                        </button>
                    </motion.div>

                    {/* KPI Cards Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        {/* Daily Leads Card */}
                        <motion.div 
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.1 }}
                            className="bg-white dark:bg-slate-800 p-6 rounded-[28px] shadow-sm border border-slate-100 dark:border-slate-700/60 relative overflow-hidden flex flex-col justify-between group h-full"
                        >
                            <div className="absolute right-0 top-0 w-24 h-24 bg-blue-500/5 rounded-full -mr-6 -mt-6 transition-transform group-hover:scale-110"></div>
                            <div>
                                <div className="flex justify-between items-center mb-4">
                                    <span className="px-2.5 py-1 rounded-xl bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 text-[10px] font-black">امروز</span>
                                    <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                                        <Activity className="w-5 h-5" />
                                    </div>
                                </div>
                                <p className="text-xs font-bold text-slate-400 dark:text-slate-500 mb-1">سرنخ‌های ورودی امروز</p>
                                <h3 className="text-3xl font-black text-slate-800 dark:text-white font-mono">{kpiStats.daily.count.toLocaleString('fa-IR')} <span className="text-sm font-bold text-slate-400">سرنخ</span></h3>
                            </div>
                            <button
                                onClick={() => handleCopyReport('today')}
                                className="mt-6 w-full py-2 bg-slate-50 hover:bg-blue-50 hover:text-blue-600 dark:bg-slate-900/40 dark:hover:bg-blue-950/20 dark:text-slate-300 dark:hover:text-blue-400 rounded-xl text-xs font-bold transition-all border border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5"
                            >
                                <Copy className="w-3.5 h-3.5" />
                                کپی گزارش امروز 🆕
                            </button>
                        </motion.div>

                        {/* Weekly Leads Card */}
                        <motion.div 
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.2 }}
                            className="bg-white dark:bg-slate-800 p-6 rounded-[28px] shadow-sm border border-slate-100 dark:border-slate-700/60 relative overflow-hidden flex flex-col justify-between group h-full"
                        >
                            <div className="absolute right-0 top-0 w-24 h-24 bg-indigo-500/5 rounded-full -mr-6 -mt-6 transition-transform group-hover:scale-110"></div>
                            <div>
                                <div className="flex justify-between items-center mb-4">
                                    <span className="px-2.5 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 text-[10px] font-black">۷ روز اخیر</span>
                                    <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                                        <Calendar className="w-5 h-5" />
                                    </div>
                                </div>
                                <p className="text-xs font-bold text-slate-400 dark:text-slate-500 mb-1">سرنخ‌های ورودی این هفته</p>
                                <h3 className="text-3xl font-black text-slate-800 dark:text-white font-mono">{kpiStats.weekly.count.toLocaleString('fa-IR')} <span className="text-sm font-bold text-slate-400">سرنخ</span></h3>
                            </div>
                            <button
                                onClick={() => handleCopyReport('week')}
                                className="mt-6 w-full py-2 bg-slate-50 hover:bg-indigo-50 hover:text-indigo-600 dark:bg-slate-900/40 dark:hover:bg-indigo-950/20 dark:text-slate-300 dark:hover:text-indigo-400 rounded-xl text-xs font-bold transition-all border border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5"
                            >
                                <Copy className="w-3.5 h-3.5" />
                                کپی گزارش هفتگی 📅
                            </button>
                        </motion.div>

                        {/* 28-Day Leads Card */}
                        <motion.div 
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.3 }}
                            className="bg-white dark:bg-slate-800 p-6 rounded-[28px] shadow-sm border border-slate-100 dark:border-slate-700/60 relative overflow-hidden flex flex-col justify-between group h-full"
                        >
                            <div className="absolute right-0 top-0 w-24 h-24 bg-pink-500/5 rounded-full -mr-6 -mt-6 transition-transform group-hover:scale-110"></div>
                            <div>
                                <div className="flex justify-between items-center mb-4">
                                    <span className="px-2.5 py-1 rounded-xl bg-pink-50 dark:bg-pink-950/30 text-pink-600 dark:text-pink-400 text-[10px] font-black">۲۸ روز اخیر</span>
                                    <div className="p-2.5 rounded-xl bg-pink-500/10 text-pink-600 dark:text-pink-400">
                                        <TrendingUp className="w-5 h-5" />
                                    </div>
                                </div>
                                <p className="text-xs font-bold text-slate-400 dark:text-slate-500 mb-1">سرنخ‌های ورودی ۲۸ روز اخیر</p>
                                <h3 className="text-3xl font-black text-slate-800 dark:text-white font-mono">{kpiStats.month28.count.toLocaleString('fa-IR')} <span className="text-sm font-bold text-slate-400">سرنخ</span></h3>
                            </div>
                            <button
                                onClick={() => handleCopyReport('28days')}
                                className="mt-6 w-full py-2 bg-slate-50 hover:bg-pink-50 hover:text-pink-600 dark:bg-slate-900/40 dark:hover:bg-pink-950/20 dark:text-slate-300 dark:hover:text-pink-400 rounded-xl text-xs font-bold transition-all border border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5"
                            >
                                <Copy className="w-3.5 h-3.5" />
                                کپی گزارش ۲۸ روزه 🗓️
                            </button>
                        </motion.div>
                    </div>

                    {/* Advanced KPI Standards Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                        {[
                            {
                                label: 'نرخ پیگیری اولیه',
                                value: `${extendedKpis.contactRate}%`,
                                desc: 'نسبت تماس‌ها به کل لیدها',
                                icon: PhoneCall,
                                color: 'text-sky-600 bg-sky-50 dark:bg-sky-950/30'
                            },
                            {
                                label: 'نرخ تشکیل جلسه',
                                value: `${extendedKpis.meetingRate}%`,
                                desc: 'جلسات حضوری به تماس‌ها',
                                icon: Award,
                                color: 'text-violet-600 bg-violet-50 dark:bg-violet-950/30'
                            },
                            {
                                label: 'نرخ موفقیت نهایی',
                                value: `${extendedKpis.winRate}%`,
                                desc: 'خرید موفق به کل لیدها',
                                icon: CheckCircle2,
                                color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30'
                            },
                            {
                                label: 'نرخ عدم پاسخ‌دهی',
                                value: `${extendedKpis.noAnswerRate}%`,
                                desc: 'لیدهای بی‌پاسخ به کل',
                                icon: HelpCircle,
                                color: 'text-rose-600 bg-rose-50 dark:bg-rose-950/30'
                            },
                            {
                                label: 'پایپ‌لاین فعال مذاکره',
                                value: `${extendedKpis.activePipelineRate}%`,
                                desc: 'لیدهای در حال پیشرفت',
                                icon: Flame,
                                color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/30'
                            }
                        ].map((kpi, kIdx) => (
                            <motion.div
                                key={kIdx}
                                initial={{ opacity: 0, y: 15 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: 0.1 * kIdx }}
                                className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-700/60 shadow-sm flex flex-col justify-between"
                            >
                                <div className="flex items-center gap-3">
                                    <div className={`p-2 rounded-xl ${kpi.color}`}>
                                        <kpi.icon className="w-5 h-5" />
                                    </div>
                                    <span className="text-xs font-black text-slate-800 dark:text-slate-200">{kpi.label}</span>
                                </div>
                                <div className="mt-4">
                                    <h4 className="text-2xl font-black text-slate-900 dark:text-white font-mono">{kpi.value}</h4>
                                    <p className="text-[10px] text-slate-400 font-bold mt-1">{kpi.desc}</p>
                                </div>
                            </motion.div>
                        ))}
                    </div>

                    {/* Sources (منابع ورودی مشتریان) Section */}
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700/60"
                    >
                        <div className="flex items-center justify-between mb-6">
                            <h3 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                                <Share2 className="w-5 h-5 text-pink-500" />
                                منابع ورودی مشتریان (کانال‌های جذب)
                            </h3>
                            <span className="text-[11px] text-slate-400 font-bold">نمای توزیع کانال‌های ورودی لیدها</span>
                        </div>
                        
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                            {referenceStats.slice(0, 8).map((src, sIdx) => {
                                const total = filteredUsers.length;
                                const percent = total > 0 ? ((src.value / total) * 100).toFixed(1) : '0';
                                return (
                                    <div key={sIdx} className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-2xl border border-slate-100/60 dark:border-slate-800 space-y-2">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="font-black text-slate-700 dark:text-slate-300">{src.name}</span>
                                            <span className="font-mono font-black text-slate-500">{src.value.toLocaleString('fa-IR')} لید</span>
                                        </div>
                                        <div className="w-full bg-slate-200/60 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                                            <div 
                                                className="bg-gradient-to-r from-pink-500 to-indigo-500 h-full rounded-full" 
                                                style={{ width: `${percent}%` }}
                                            ></div>
                                        </div>
                                        <div className="flex justify-between items-center text-[10px] text-slate-400 font-bold">
                                            <span>سهم از کل لیدها</span>
                                            <span>{percent}%</span>
                                        </div>
                                    </div>
                                );
                            })}
                            {referenceStats.length === 0 && (
                                <p className="text-center text-xs text-slate-400 py-6 col-span-full">هیچ منبع ورودی ثبت نشده است.</p>
                            )}
                        </div>
                    </motion.div>

                    {/* Lead Status Breakdown Table & Sales Funnel */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* Status Breakdown Table */}
                        <motion.div 
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.4 }}
                            className="lg:col-span-2 bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700/60"
                        >
                            <h3 className="text-lg font-black text-slate-800 dark:text-white mb-6 flex items-center gap-2">
                                <Layers className="w-5 h-5 text-indigo-500" />
                                مقایسه وضعیت سرنخ‌ها (در ۳ بازه زمانی)
                            </h3>
                            <div className="overflow-x-auto">
                                <table className="w-full text-right text-xs">
                                    <thead>
                                        <tr className="border-b border-slate-100 dark:border-slate-700 text-slate-400 font-bold">
                                            <th className="pb-3 pr-2">وضعیت سرنخ</th>
                                            <th className="pb-3 text-center">امروز</th>
                                            <th className="pb-3 text-center">این هفته</th>
                                            <th className="pb-3 text-center">۲۸ روز اخیر</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100/60 dark:divide-slate-700/40">
                                        {[
                                            { status: LeadStatus.NEW, label: 'جدید', badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300' },
                                            { status: LeadStatus.CONTACTED, label: 'تماس گرفته شده', badgeClass: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400' },
                                            { status: LeadStatus.NO_ANSWER, label: 'پاسخ نداد', badgeClass: 'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400' },
                                            { status: LeadStatus.MEETING, label: 'جلسه حضوری', badgeClass: 'bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-400' },
                                            { status: LeadStatus.NEGOTIATION, label: 'در حال مذاکره', badgeClass: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400' },
                                            { status: LeadStatus.WON, label: 'موفق (خرید)', badgeClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400' },
                                            { status: LeadStatus.LOST, label: 'ناموفق', badgeClass: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400' }
                                        ].map((item, idx) => {
                                            const dCount = kpiStats.daily.status[item.status] || 0;
                                            const wCount = kpiStats.weekly.status[item.status] || 0;
                                            const m28Count = kpiStats.month28.status[item.status] || 0;

                                            const dPct = kpiStats.daily.count > 0 ? (dCount / kpiStats.daily.count) * 100 : 0;
                                            const wPct = kpiStats.weekly.count > 0 ? (wCount / kpiStats.weekly.count) * 100 : 0;
                                            const m28Pct = kpiStats.month28.count > 0 ? (m28Count / kpiStats.month28.count) * 100 : 0;

                                            return (
                                                <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/10">
                                                    <td className="py-3.5 pr-2">
                                                        <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black ${item.badgeClass}`}>
                                                            {item.label}
                                                        </span>
                                                    </td>
                                                    <td className="py-3.5 text-center font-mono">
                                                        <div className="font-bold text-slate-800 dark:text-slate-200">
                                                            {dCount.toLocaleString('fa-IR')}
                                                        </div>
                                                        {dCount > 0 && (
                                                            <div className="w-12 mx-auto bg-slate-100 dark:bg-slate-700 h-1 rounded-full overflow-hidden mt-1">
                                                                <div className="bg-blue-500 h-full" style={{ width: `${dPct}%` }}></div>
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 text-center font-mono">
                                                        <div className="font-bold text-slate-800 dark:text-slate-200">
                                                            {wCount.toLocaleString('fa-IR')}
                                                        </div>
                                                        {wCount > 0 && (
                                                            <div className="w-12 mx-auto bg-slate-100 dark:bg-slate-700 h-1 rounded-full overflow-hidden mt-1">
                                                                <div className="bg-indigo-500 h-full" style={{ width: `${wPct}%` }}></div>
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 text-center font-mono">
                                                        <div className="font-bold text-slate-800 dark:text-slate-200">
                                                            {m28Count.toLocaleString('fa-IR')}
                                                        </div>
                                                        {m28Count > 0 && (
                                                            <div className="w-12 mx-auto bg-slate-100 dark:bg-slate-700 h-1 rounded-full overflow-hidden mt-1">
                                                                <div className="bg-pink-500 h-full" style={{ width: `${m28Pct}%` }}></div>
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </motion.div>

                        {/* Sales Funnel */}
                        <motion.div 
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.5 }}
                            className="bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700/60 flex flex-col justify-between"
                        >
                            <div>
                                <h3 className="text-lg font-black text-slate-800 dark:text-white mb-6 flex items-center gap-2">
                                    <Award className="w-5 h-5 text-amber-500" />
                                    قیمت کل و قیف فروش CRM
                                </h3>
                                
                                <div className="space-y-4">
                                    {[
                                        { 
                                            label: '۱. ورود لید جدید (جدید)', 
                                            count: kpiStats.funnel[LeadStatus.NEW], 
                                            width: 'w-full', 
                                            gradient: 'from-slate-400 to-slate-500 text-slate-100' 
                                        },
                                        { 
                                            label: '۲. ارتباط اولیه (تماس/پاسخ نداد)', 
                                            count: kpiStats.funnel[LeadStatus.CONTACTED] + kpiStats.funnel[LeadStatus.NO_ANSWER], 
                                            width: 'w-[90%]', 
                                            gradient: 'from-sky-400 to-sky-500 text-sky-100' 
                                        },
                                        { 
                                            label: '۳. تشکیل جلسه (جلسه حضوری)', 
                                            count: kpiStats.funnel[LeadStatus.MEETING], 
                                            width: 'w-[80%]', 
                                            gradient: 'from-indigo-500 to-indigo-600 text-indigo-100' 
                                        },
                                        { 
                                            label: '۴. مذاکره نهایی (در حال مذاکره)', 
                                            count: kpiStats.funnel[LeadStatus.NEGOTIATION], 
                                            width: 'w-[70%]', 
                                            gradient: 'from-amber-500 to-amber-600 text-amber-100' 
                                        },
                                        { 
                                            label: '۵. خروجی موفق (خرید نهایی)', 
                                            count: kpiStats.funnel[LeadStatus.WON], 
                                            width: 'w-[60%]', 
                                            gradient: 'from-emerald-500 to-emerald-600 text-emerald-100' 
                                        }
                                    ].map((stage, sIdx, sArr) => {
                                        const totalLeads = users.length;
                                        const stageRate = totalLeads > 0 ? ((stage.count / totalLeads) * 100).toFixed(1) : '0';
                                        
                                        return (
                                            <div key={sIdx} className="flex flex-col items-center">
                                                <div className={`${stage.width} bg-gradient-to-r ${stage.gradient} rounded-2xl p-3.5 shadow-sm relative group overflow-hidden`}>
                                                    <div className="absolute inset-0 bg-white/5 opacity-0 group-hover:opacity-100 transition-opacity"></div>
                                                    <div className="flex justify-between items-center text-[11px] font-black">
                                                        <span>{stage.label}</span>
                                                        <div className="flex items-center gap-2 font-mono">
                                                            <span>{stage.count.toLocaleString('fa-IR')}</span>
                                                            <span className="opacity-75 bg-black/15 px-1.5 py-0.5 rounded-lg">{stageRate}%</span>
                                                        </div>
                                                    </div>
                                                </div>
                                                {sIdx < sArr.length - 1 && (
                                                    <div className="w-0.5 h-3 bg-slate-200 dark:bg-slate-700 my-0.5"></div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            <p className="text-[10px] text-slate-400 dark:text-slate-500 text-center font-bold mt-6 leading-relaxed">
                                درصدها نشان‌دهنده نسبت تعداد سرنخ‌ها در هر مرحله به کل سرنخ‌های ثبت شده در سیستم هستند.
                            </p>
                        </motion.div>
                    </div>

                    {/* Interactive Report Simulator & Customizer Card */}
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700/60"
                    >
                        <div className="flex items-center gap-3 mb-6">
                            <div className="p-2.5 bg-gradient-to-tr from-pink-500 to-rose-500 rounded-2xl text-white">
                                <FileSpreadsheet className="w-6 h-6" />
                            </div>
                            <div>
                                <h3 className="text-lg font-black text-slate-800 dark:text-white">شخصی‌سازی و پیش‌نمایش کپی آمار 📊</h3>
                                <p className="text-[11px] text-slate-400 dark:text-slate-500 font-bold">متن گزارش کپی شده را به دلخواه خود با انواع بخش‌ها، امضا، عنوان و یادداشت سفارشی سازی کنید.</p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
                            {/* Controls Panel */}
                            <div className="xl:col-span-5 space-y-6">
                                <div className="space-y-4">
                                    <h4 className="text-xs font-black text-indigo-500">تنظیمات محتوا</h4>
                                    
                                    {/* Report Period Selector */}
                                    <div className="space-y-1.5">
                                        <label className="text-xs font-bold text-slate-500 block">بازه زمانی گزارش کپی:</label>
                                        <select
                                            value={previewPeriod}
                                            onChange={(e) => setPreviewPeriod(e.target.value as any)}
                                            className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 outline-none text-xs font-bold"
                                        >
                                            <option value="all">کل دوره</option>
                                            <option value="today">امروز</option>
                                            <option value="week">هفته اخیر</option>
                                            <option value="28days">۲۸ روز اخیر</option>
                                        </select>
                                    </div>

                                    {/* Report Title */}
                                    <div className="space-y-1.5">
                                        <label className="text-xs font-bold text-slate-500 block">عنوان گزارش:</label>
                                        <input
                                            type="text"
                                            value={reportTitle}
                                            onChange={(e) => setReportTitle(e.target.value)}
                                            placeholder="مثال: گزارش عملکرد فروش"
                                            className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 outline-none text-xs font-bold animate-pulse"
                                        />
                                    </div>

                                    {/* Custom Note */}
                                    <div className="space-y-1.5">
                                        <label className="text-xs font-bold text-slate-500 block">یادداشت اختصاصی (اضافه به بالای گزارش):</label>
                                        <textarea
                                            value={reportCustomNote}
                                            onChange={(e) => setReportCustomNote(e.target.value)}
                                            placeholder="یادداشت کوتاهی که تمایل دارید در ابتدا نوشته شود..."
                                            rows={2}
                                            className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 outline-none text-xs font-bold resize-none"
                                        />
                                    </div>

                                    {/* Report Signature */}
                                    <div className="space-y-1.5">
                                        <label className="text-xs font-bold text-slate-500 block">امضا و تبریک پایانی:</label>
                                        <input
                                            type="text"
                                            value={reportSignature}
                                            onChange={(e) => setReportSignature(e.target.value)}
                                            placeholder="مثال: با آرزوی موفقیت، مدیریت فروش"
                                            className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 outline-none text-xs font-bold"
                                        />
                                    </div>
                                </div>

                                <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-700/60">
                                    <h4 className="text-xs font-black text-rose-500">گزینه‌های نمایش</h4>
                                    
                                    <label className="flex items-center gap-3 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={includeDetails}
                                            onChange={(e) => setIncludeDetails(e.target.checked)}
                                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                        />
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300">درج آمار تفکیکی وضعیت سرنخ‌ها</span>
                                    </label>

                                    <label className="flex items-center gap-3 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={includeSources}
                                            onChange={(e) => setIncludeSources(e.target.checked)}
                                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                        />
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300">درج برترین منابع ورودی مشتریان (کانال‌ها)</span>
                                    </label>

                                    <label className="flex items-center gap-3 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={includeMetrics}
                                            onChange={(e) => setIncludeMetrics(e.target.checked)}
                                            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                        />
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300">درج نرخ‌های پیشرفته KPI (تبدیل و پیگیری)</span>
                                    </label>
                                </div>
                            </div>

                            {/* Chat Preview Simulator */}
                            <div className="xl:col-span-7 flex flex-col h-full justify-between">
                                <div className="space-y-2 mb-3">
                                    <span className="text-[11px] font-black text-slate-400 block">پیش‌نمایش زنده در پیام‌رسان‌ها (بله / تلگرام / واتساپ):</span>
                                    
                                    <div className="bg-slate-900 text-slate-100 rounded-[24px] p-5 shadow-inner border border-slate-800 font-mono text-[11px] leading-relaxed relative overflow-hidden min-h-[300px]">
                                        {/* Chat header style */}
                                        <div className="absolute top-0 inset-x-0 bg-slate-800/80 px-4 py-2 border-b border-slate-800 text-[10px] text-slate-400 font-black flex justify-between items-center">
                                            <span>کانال گزارشات هوشمند 📊</span>
                                            <span className="text-[9px] opacity-60">امروز</span>
                                        </div>
                                        
                                        <div className="pt-8 overflow-y-auto max-h-[360px] whitespace-pre-wrap select-all selection:bg-indigo-500 font-mono text-xs">
                                            {generatedReportText}
                                        </div>
                                    </div>
                                </div>

                                <button
                                    onClick={() => copyToClipboard(generatedReportText)}
                                    className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-black py-3 rounded-2xl text-xs shadow-lg shadow-indigo-500/10 flex items-center justify-center gap-2 active:scale-95 transition-all mt-2"
                                >
                                    <Copy className="w-4 h-4" />
                                    کپی گزارش شخصی‌سازی شده با ایموجی 📋📊
                                </button>
                            </div>
                        </div>
                    </motion.div>
                </div>
            )}

            {/* Analytics Tab */}
            {activeSubTab === 'analytics' && (
                <div className="space-y-8">
                    {/* Filters for Manual Analytics */}
                    <div className="hidden flex flex-col lg:flex-row gap-4 items-end lg:items-center bg-white dark:bg-slate-800 p-2 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700 self-end justify-end">
                        <div className="flex bg-slate-100 dark:bg-slate-900/50 p-1 rounded-xl">
                            {[
                                { id: 'all', label: 'کل' },
                                { id: 'today', label: 'امروز' },
                                { id: 'week', label: 'هفته' },
                                { id: '28days', label: '۲۸ روز' }
                            ].map(range => (
                                <button 
                                    key={range.id}
                                    onClick={() => handleTimeRangeChange(range.id as TimeRange)}
                                    className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${timeRange === range.id ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'}`}
                                >
                                    {range.label}
                                </button>
                            ))}
                        </div>

                        <div className="flex gap-2 w-full sm:w-auto">
                            <select
                                value={operatorFilter}
                                onChange={(e) => setOperatorFilter(e.target.value)}
                                className="w-full sm:w-32 px-3 py-2 border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-200 outline-none text-xs font-bold"
                            >
                                <option value="">همه پاسخگویان</option>
                                <option value="989002955551">989002955551</option>
                            </select>
                            <select
                                value={selectedMonth}
                                onChange={(e) => handleManualFilterChange('month', e.target.value)}
                                className="w-full sm:w-32 px-3 py-2 border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-200 outline-none text-xs font-bold"
                            >
                                <option value="all">ماه (همه)</option>
                                {PERSIAN_MONTHS.map((m, idx) => (
                                    <option key={idx} value={idx}>{m}</option>
                                ))}
                            </select>
                            <select
                                value={selectedDay}
                                onChange={(e) => handleManualFilterChange('day', e.target.value)}
                                disabled={selectedMonth === 'all'}
                                className="w-full sm:w-24 px-3 py-2 border border-slate-200 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-200 outline-none text-xs font-bold disabled:opacity-50"
                            >
                                <option value="all">روز (همه)</option>
                                {Array.from({ length: 31 }, (_, i) => i + 1).map(d => (
                                    <option key={d} value={d}>{d}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* Authoritative Full-DB Summary Cards */}
                    {serverOverview && (
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 bg-gradient-to-l from-indigo-50/70 to-sky-50/50 dark:from-slate-800 dark:to-slate-800/90 p-4 rounded-[24px] border border-indigo-100 dark:border-slate-700">
                            <div>
                                <p className="text-[10px] font-bold text-slate-500">کل سرنخ‌های دیتابیس</p>
                                <p className="text-lg font-black font-mono text-slate-800 dark:text-white">{serverOverview.totals.contacts.toLocaleString('fa-IR')}</p>
                            </div>
                            <div>
                                <p className="text-[10px] font-bold text-slate-500">کل تماس‌های ثبت‌شده</p>
                                <p className="text-lg font-black font-mono text-sky-700 dark:text-sky-300">{serverOverview.totals.callLogs.toLocaleString('fa-IR')}</p>
                            </div>
                            <div>
                                <p className="text-[10px] font-bold text-slate-500">تماس پاسخ / بی‌پاسخ</p>
                                <p className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-300">
                                    {serverOverview.totals.answeredCalls.toLocaleString('fa-IR')} / <span className="text-rose-600 dark:text-rose-400">{serverOverview.totals.unansweredCalls.toLocaleString('fa-IR')}</span>
                                </p>
                            </div>
                            <div>
                                <p className="text-[10px] font-bold text-slate-500">کل ملاقات‌ها</p>
                                <p className="text-lg font-black font-mono text-indigo-700 dark:text-indigo-300">{serverOverview.totals.meetings.toLocaleString('fa-IR')}</p>
                            </div>
                            <div>
                                <p className="text-[10px] font-bold text-slate-500">کل سفارش‌ها</p>
                                <p className="text-lg font-black font-mono text-amber-700 dark:text-amber-300">{serverOverview.totals.orders.toLocaleString('fa-IR')}</p>
                            </div>
                            <div>
                                <p className="text-[10px] font-bold text-slate-500">کل نظرسنجی‌های دیتابیس</p>
                                <p className="text-lg font-black font-mono text-purple-700 dark:text-purple-300">
                                    {((serverOverview.totals.surveyJournalCount || 0) + serverOverview.totals.surveyResponses).toLocaleString('fa-IR')}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Summary Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <StatCard 
                            title={stats.isFiltered ? 'تعداد در بازه انتخابی' : 'کل مشتریان (سرنخ‌ها)'}
                            value={(!stats.isFiltered && serverOverview ? serverOverview.totals.contacts : stats.totalUsers).toLocaleString('fa-IR')}
                            icon={Users}
                            color="bg-blue-500"
                            delay={0.1}
                        />
                        <StatCard 
                            title="ثبت نام امروز"
                            value={stats.todayRegistrations.toLocaleString('fa-IR')}
                            icon={Activity}
                            color="bg-emerald-500"
                            delay={0.2}
                        />
                        <StatCard 
                            title="فروش موفق (تکمیل شده)"
                            value={orderStats.completed.toLocaleString('fa-IR')}
                            subtitle={`نرخ تبدیل: ${orderStats.conversionRate}%`}
                            icon={ShoppingCart}
                            color="bg-amber-500"
                            delay={0.3}
                        />
                        <StatCard 
                            title="محبوب‌ترین خودرو"
                            value={stats.topCar}
                            icon={CarIcon}
                            color="bg-purple-500"
                            delay={0.4}
                        />
                    </div>

                    {/* Main Charts */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* Registration Trend Area Chart */}
                        <motion.div 
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.5 }}
                            className="lg:col-span-2 bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700"
                        >
                            <h3 className="text-lg font-black text-slate-800 dark:text-white mb-6 flex items-center gap-2">
                                <TrendingUp className="w-5 h-5 text-indigo-500" />
                                روند ثبت سرنخ‌ها
                            </h3>
                            <div className="h-[300px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={dailyRegistrations} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                        <defs>
                                            <linearGradient id="colorCount" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3}/>
                                                <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                        <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#94a3b8'}} />
                                        <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#94a3b8'}} />
                                        <Tooltip content={<CustomTooltip />} />
                                        <Area type="monotone" dataKey="count" name="تعداد" stroke="#6366f1" strokeWidth={3} fillOpacity={1} fill="url(#colorCount)" />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>
                        </motion.div>

                        {/* Car Demand Pie Chart */}
                        <motion.div 
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.6 }}
                            className="bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700"
                        >
                            <h3 className="text-lg font-black text-slate-800 dark:text-white mb-6 flex items-center gap-2">
                                <CarIcon className="w-5 h-5 text-sky-500" />
                                تقاضای خودروها
                            </h3>
                            <div className="h-[250px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie
                                            data={carDemand}
                                            cx="50%"
                                            cy="50%"
                                            innerRadius={60}
                                            outerRadius={80}
                                            paddingAngle={5}
                                            dataKey="value"
                                        >
                                            {carDemand.map((entry, index) => (
                                                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                            ))}
                                        </Pie>
                                        <Tooltip content={<CustomTooltip />} />
                                    </PieChart>
                                </ResponsiveContainer>
                            </div>
                            <div className="mt-4 grid grid-cols-2 gap-2 max-h-24 overflow-y-auto custom-scrollbar pr-1">
                                {carDemand.map((stat, index) => (
                                    <div key={stat.name} className="flex items-center gap-2">
                                        <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: COLORS[index % COLORS.length] }}></div>
                                        <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 truncate" title={stat.name}>{stat.name}</span>
                                    </div>
                                ))}
                            </div>
                        </motion.div>
                    </div>

                    {/* Secondary Charts */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* Province Distribution Bar Chart */}
                        <motion.div 
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.7 }}
                            className="bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700"
                        >
                            <h3 className="text-lg font-black text-slate-800 dark:text-white mb-6 flex items-center gap-2">
                                <Map className="w-5 h-5 text-teal-500" />
                                پراکندگی جغرافیایی (استان‌ها)
                            </h3>
                            <div className="h-[300px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={provinceStats} layout="vertical" margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                                        <XAxis type="number" axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#94a3b8'}} />
                                        <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#64748b'}} width={80} />
                                        <Tooltip content={<CustomTooltip />} cursor={{fill: 'transparent'}} />
                                        <Bar dataKey="value" name="تعداد" fill="#14b8a6" radius={[0, 4, 4, 0]} barSize={20}>
                                            {provinceStats.map((entry, index) => (
                                                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                            ))}
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </motion.div>

                        {/* Reference Source Bar Chart */}
                        <motion.div 
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.8 }}
                            className="bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700"
                        >
                            <h3 className="text-lg font-black text-slate-800 dark:text-white mb-6 flex items-center gap-2">
                                <Megaphone className="w-5 h-5 text-orange-500" />
                                منابع ورودی مشتریان
                            </h3>
                            <div className="h-[300px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={referenceStats} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#64748b'}} />
                                        <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#94a3b8'}} />
                                        <Tooltip content={<CustomTooltip />} cursor={{fill: 'transparent'}} />
                                        <Bar dataKey="value" name="تعداد" fill="#f59e0b" radius={[4, 4, 0, 0]} barSize={30} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </motion.div>
                    </div>

                    {/* Channel-to-Sale Attribution Report */}
                    {channelAttributionReport.rows.length > 0 && (
                        <motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.85 }}
                            className="bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                                <div>
                                    <h3 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                                        <Megaphone className="w-5 h-5 text-emerald-500" />
                                        گزارش فروش و نرخ تبدیل حاصل از هر کانال تبلیغاتی
                                    </h3>
                                    <p className="text-xs text-slate-400 mt-1 font-bold">
                                        تطبیق خودکار منبع ورودی سرنخ‌های CRM با سفارش‌های فروش واقعی هر کانال
                                    </p>
                                </div>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs text-right">
                                    <thead>
                                        <tr className="text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                                            <th className="py-2.5 px-3 font-bold">کانال / منبع تبلیغاتی</th>
                                            <th className="py-2.5 px-3 font-bold">تعداد سرنخ</th>
                                            <th className="py-2.5 px-3 font-bold">فروش موفق / سفارش</th>
                                            <th className="py-2.5 px-3 font-bold">نرخ تبدیل</th>
                                            <th className="py-2.5 px-3 font-bold">جمع مبلغ فروش (تومان)</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                                        {channelAttributionReport.rows.slice(0, 12).map((row) => (
                                            <tr key={row.channelId} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/30">
                                                <td className="py-2.5 px-3 font-black text-slate-800 dark:text-white">
                                                    {row.channelName}
                                                    {row.isConfiguredChannel && (
                                                        <span className="mr-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300">
                                                            کانال ثبت‌شده
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="py-2.5 px-3 font-mono font-bold text-slate-700 dark:text-slate-200">
                                                    {row.totalLeads.toLocaleString('fa-IR')}
                                                </td>
                                                <td className="py-2.5 px-3 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                                                    {row.effectiveSalesUnits.toLocaleString('fa-IR')} فروش ({row.matchedOrdersCount.toLocaleString('fa-IR')} سفارش)
                                                </td>
                                                <td className="py-2.5 px-3">
                                                    <span className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-mono font-bold">
                                                        {row.conversionRatePercent.toLocaleString('fa-IR')}٪
                                                    </span>
                                                </td>
                                                <td className="py-2.5 px-3 font-mono font-bold text-slate-700 dark:text-slate-200">
                                                    {row.totalRevenue > 0 ? row.totalRevenue.toLocaleString('fa-IR') : '-'}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </motion.div>
                    )}

                    {/* CRM Interactions & Activities Breakdown */}
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.9 }}
                        className="bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700"
                    >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                            <div>
                                <h3 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                                    <Activity className="w-5 h-5 text-indigo-500" />
                                    تحلیل تعاملات و ارتباطات CRM (تماس‌ها، جلسات و وقایع)
                                </h3>
                                <p className="text-xs text-slate-400 mt-1 font-bold">بر اساس داده‌های همگام لاگ تماس‌های CRM، قرارهای ملاقات و وقایع ثبت‌شده در پرونده‌ها</p>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
                            <div className="bg-sky-50 dark:bg-sky-950/30 p-4 rounded-2xl border border-sky-100 dark:border-sky-900/40">
                                <p className="text-[11px] font-bold text-sky-600 dark:text-sky-400">کل تعاملات ثبت شده</p>
                                <p className="text-2xl font-black text-slate-800 dark:text-white mt-1 font-mono">
                                    {(dateFilteredCallLogs.length + dateFilteredMeetings.length + dateFilteredJournals.length).toLocaleString('fa-IR')}
                                </p>
                            </div>
                            <div className="bg-emerald-50 dark:bg-emerald-950/30 p-4 rounded-2xl border border-emerald-100 dark:border-emerald-900/40">
                                <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">تماس‌های پاسخ داده شده</p>
                                <p className="text-2xl font-black text-slate-800 dark:text-white mt-1 font-mono">
                                    {dateFilteredCallLogs.filter((c) => c.isAnswered).length.toLocaleString('fa-IR')}
                                </p>
                            </div>
                            <div className="bg-rose-50 dark:bg-rose-950/30 p-4 rounded-2xl border border-rose-100 dark:border-rose-900/40">
                                <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">تماس‌های جدید (بی‌پاسخ / پیگیری)</p>
                                <p className="text-2xl font-black text-slate-800 dark:text-white mt-1 font-mono">
                                    {dateFilteredCallLogs.filter((c) => c.isNew).length.toLocaleString('fa-IR')}
                                </p>
                            </div>
                            <div className="bg-purple-50 dark:bg-purple-950/30 p-4 rounded-2xl border border-purple-100 dark:border-purple-900/40">
                                <p className="text-[11px] font-bold text-purple-600 dark:text-purple-400">ملاقات‌ها و یادداشت‌های پرونده</p>
                                <p className="text-2xl font-black text-slate-800 dark:text-white mt-1 font-mono">
                                    {(dateFilteredMeetings.length + dateFilteredJournals.length).toLocaleString('fa-IR')}
                                </p>
                            </div>
                        </div>

                        <div className="h-[280px] w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart 
                                    data={[
                                        { name: 'تماس پاسخ داده شده', value: dateFilteredCallLogs.filter((c) => c.isAnswered).length, fill: '#10b981' },
                                        { name: 'تماس جدید (بی‌پاسخ)', value: dateFilteredCallLogs.filter((c) => c.isNew).length, fill: '#f43f5e' },
                                        { name: 'جلسه حضوری', value: dateFilteredMeetings.length, fill: '#8b5cf6' },
                                        { name: 'یادداشت پرونده', value: dateFilteredJournals.length, fill: '#f59e0b' },
                                    ]}
                                    margin={{ top: 20, right: 30, left: 0, bottom: 5 }}
                                >
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 11, fill: '#64748b'}} />
                                    <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#94a3b8'}} />
                                    <Tooltip content={<CustomTooltip />} cursor={{fill: 'transparent'}} />
                                    <Bar dataKey="value" name="تعداد رویداد" radius={[6, 6, 0, 0]} barSize={45}>
                                        {[
                                            { fill: '#10b981' },
                                            { fill: '#f43f5e' },
                                            { fill: '#8b5cf6' },
                                            { fill: '#f59e0b' },
                                        ].map((entry, index) => (
                                            <Cell key={`cell-${index}`} fill={entry.fill} />
                                        ))}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </motion.div>
                </div>
            )}

            {/* Meetings Tab */}
            {activeSubTab === 'meetings' && (() => {
                const useServerMeetings = !reportsDateRange && Boolean(serverMeetingsSummary);
                const stageMap = new globalThis.Map<string, number>();
                if (useServerMeetings && serverMeetingsSummary) {
                    serverMeetingsSummary.byStage.forEach((s) => stageMap.set(s.label, s.count));
                } else {
                    dateFilteredMeetings.forEach((m) => {
                        const k = m.stage || 'نامشخص';
                        stageMap.set(k, (stageMap.get(k) || 0) + 1);
                    });
                }
                const totalMeetingsCount = useServerMeetings && serverMeetingsSummary
                    ? serverMeetingsSummary.total
                    : dateFilteredMeetings.length;
                const heldCount = stageMap.get('برگزار شد') || 0;
                const scheduledCount = stageMap.get('تعیین وقت') || 0;
                const cancelledCount = stageMap.get('برگزار نشد') || 0;
                const invitedCount = stageMap.get('دعوت') || 0;
                const meetingPieData = [
                    { name: 'دعوت اولیه', value: invitedCount },
                    { name: 'تعیین وقت', value: scheduledCount },
                    { name: 'برگزار شد', value: heldCount },
                    { name: 'برگزار نشد', value: cancelledCount },
                ].filter((item) => item.value > 0);
                return (
                <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                        <StatCard 
                            title="کل ملاقات‌ها" 
                            value={totalMeetingsCount.toLocaleString('fa-IR')} 
                            icon={Users} 
                            color="text-indigo-500" 
                            delay={0.1} 
                        />
                        <StatCard 
                            title="برگزار شده" 
                            value={heldCount.toLocaleString('fa-IR')} 
                            icon={CheckCircle2} 
                            color="text-emerald-500" 
                            delay={0.2} 
                        />
                        <StatCard 
                            title="تعیین وقت" 
                            value={scheduledCount.toLocaleString('fa-IR')} 
                            icon={Calendar} 
                            color="text-amber-500" 
                            delay={0.3} 
                        />
                        <StatCard 
                            title="برگزار نشد / لغو" 
                            value={cancelledCount.toLocaleString('fa-IR')} 
                            icon={Activity} 
                            color="text-rose-500" 
                            delay={0.4} 
                        />
                    </div>
                    
                    <div className="bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700">
                        <h3 className="text-lg font-black text-slate-800 dark:text-white mb-6 flex items-center gap-2">
                            <Users className="w-5 h-5 text-indigo-500" />
                            وضعیت برگزاری ملاقات‌های حضوری
                        </h3>
                        <div className="h-[300px] w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={meetingPieData}
                                        cx="50%"
                                        cy="50%"
                                        labelLine={false}
                                        label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                                        outerRadius={100}
                                        fill="#8884d8"
                                        dataKey="value"
                                    >
                                        {meetingPieData.map((_entry, index) => (
                                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                        ))}
                                    </Pie>
                                    <Tooltip content={<CustomTooltip />} />
                                </PieChart>
                            </ResponsiveContainer>
                        </div>
                    </div>
                </div>
                );
            })()}

            {/* Call Logs Tab */}
            {activeSubTab === 'callLogs' && (
                <div className="space-y-6">
                    {/* VoIP Data Loader & Quick Controls Bar */}
                    <div className="bg-gradient-to-l from-sky-50 to-indigo-50/70 dark:from-slate-800 dark:to-slate-800/90 border border-sky-200/80 dark:border-slate-700 rounded-[24px] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                            <div className="p-2.5 rounded-xl bg-sky-600 text-white shrink-0 shadow-sm">
                                <PhoneCall className="w-5 h-5" />
                            </div>
                            <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h4 className="text-sm font-black text-slate-800 dark:text-white">
                                        منبع داده‌های تماس و سانترال (VoIP + CRM)
                                    </h4>
                                    {reportsDateRange?.label && (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                                            بازه فعال: {reportsDateRange.label}
                                        </span>
                                    )}
                                </div>
                                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                    {Object.keys(telephonyLogsByPhone10).length > 0
                                        ? `تاریخچه تماس‌های VoIP برای ${Object.keys(telephonyLogsByPhone10).length.toLocaleString('fa-IR')} شماره مشتری از مجموع ${voipScopeUsers.length.toLocaleString('fa-IR')} مشتری بارگذاری شده است.`
                                        : 'برای دریافت کامل تماس‌های سانترال (VoIP) مشتریان، روی دکمه‌های بارگذاری کلیک کنید.'}
                                </p>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={loadNextVoipBatchAnalytics}
                                disabled={isBatchAnalyticsLoading || voipScopeUsers.length === 0}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black shadow-sm transition disabled:opacity-60 cursor-pointer"
                            >
                                {isBatchAnalyticsLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                                <span>
                                    {isBatchAnalyticsLoading
                                        ? `در حال دریافت (${batchAnalyticsProgress.done.toLocaleString('fa-IR')} از ${batchAnalyticsProgress.total.toLocaleString('fa-IR')})...`
                                        : 'دریافت ۵۰ تماس VoIP جدید'}
                                </span>
                            </button>

                            {Object.keys(telephonyLogsByPhone10).length < voipScopeUsers.length && (
                                <button
                                    type="button"
                                    onClick={loadAllVoipAnalytics}
                                    disabled={isBatchAnalyticsLoading || voipScopeUsers.length === 0}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-sm transition disabled:opacity-60 cursor-pointer"
                                >
                                    <Phone className="w-3.5 h-3.5" />
                                    <span>دریافت همه مشتریان ({voipScopeUsers.length.toLocaleString('fa-IR')})</span>
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={() => {
                                    const headers = ['جهت تماس', 'نام مشتری', 'شماره تماس', 'کارشناس پاسخ‌دهنده', 'وضعیت', 'مدت مکالمه (ثانیه)', 'انتظار صف (ثانیه)', 'تاریخ و زمان', 'جزئیات / صف'];
                                    const escapeCsv = (val: any) => {
                                        const s = val === null || val === undefined ? '' : String(val);
                                        return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
                                    };
                                    const rowsCsv = filteredCallLogsList.map((c) => [
                                        c.callType === 'OUTBOUND' ? 'خروجی' : 'ورودی',
                                        c.customerName || 'نامشخص',
                                        c.customerFormatted,
                                        c.agentName,
                                        c.isAnswered ? 'پاسخ داده شده' : 'بی‌پاسخ / از دست رفته',
                                        c.durationSec,
                                        c.waitSec,
                                        c.dateDisplay,
                                        c.notes || c.disconnectionCause || '-',
                                    ].map(escapeCsv).join(','));
                                    const blob = new Blob(['\uFEFF' + [headers.join(','), ...rowsCsv].join('\n')], { type: 'text/csv;charset=utf-8;' });
                                    const url = URL.createObjectURL(blob);
                                    const link = document.createElement('a');
                                    link.href = url;
                                    link.download = `call_logs_report_${new Date().toISOString().slice(0, 10)}.csv`;
                                    document.body.appendChild(link);
                                    link.click();
                                    document.body.removeChild(link);
                                    URL.revokeObjectURL(url);
                                    showToast('گزارش تماس‌ها در فایل اکسل/CSV دانلود شد', 'success');
                                }}
                                disabled={filteredCallLogsList.length === 0}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-sm transition disabled:opacity-50 cursor-pointer"
                            >
                                <Download className="w-4 h-4" />
                                <span>خروجی CSV</span>
                            </button>
                        </div>
                    </div>

                    {/* Top Stat Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                        <StatCard 
                            title="کل تماس‌های ثبت شده" 
                            value={callLogsTotals.total.toLocaleString('fa-IR')} 
                            subtitle={callLogsTotals.totalTalkSec > 0 ? `مجموع مکالمه: ${formatMinutesSeconds(callLogsTotals.totalTalkSec)}` : undefined}
                            icon={Phone} 
                            color="text-sky-500" 
                            delay={0.1} 
                        />
                        <StatCard 
                            title="تماس‌های پاسخ داده شده" 
                            value={callLogsTotals.answered.toLocaleString('fa-IR')} 
                            subtitle={callLogsTotals.total > 0 ? `نرخ پاسخگویی: ${Math.round((callLogsTotals.answered / callLogsTotals.total) * 100).toLocaleString('fa-IR')}٪` : undefined}
                            icon={CheckCircle2} 
                            color="text-emerald-500" 
                            delay={0.2} 
                        />
                        <StatCard 
                            title="تماس‌های جدید (بی‌پاسخ / در انتظار پیگیری)" 
                            value={callLogsTotals.newCalls.toLocaleString('fa-IR')} 
                            subtitle={callLogsTotals.avgWaitSec > 0 ? `میانگین انتظار صف: ${callLogsTotals.avgWaitSec.toLocaleString('fa-IR')} ثانیه` : undefined}
                            icon={HelpCircle} 
                            color="text-rose-500" 
                            delay={0.3} 
                        />
                        <StatCard 
                            title="ورودی به خروجی" 
                            value={`${callLogsTotals.inbound.toLocaleString('fa-IR')} / ${callLogsTotals.outbound.toLocaleString('fa-IR')}`} 
                            subtitle="ورودی / خروجی"
                            icon={PhoneCall} 
                            color="text-amber-500" 
                            delay={0.4} 
                        />
                    </div>
                    
                    {/* Charts Grid */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        <div className="bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700">
                            <h3 className="text-lg font-black text-slate-800 dark:text-white mb-6 flex items-center gap-2">
                                <Activity className="w-5 h-5 text-sky-500" />
                                وضعیت پاسخگویی تماس‌ها
                            </h3>
                            <div className="h-[300px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart 
                                        data={[
                                            { name: 'پاسخ داده شده', value: dateFilteredCallLogs.filter((c) => c.isAnswered).length },
                                            { name: 'بدون پاسخ', value: dateFilteredCallLogs.filter((c) => !c.isAnswered && c.callStatus === 'NO_ANSWER').length },
                                            { name: 'از دست رفته', value: dateFilteredCallLogs.filter((c) => !c.isAnswered && c.callStatus === 'MISSED').length },
                                            { name: 'مشغول', value: dateFilteredCallLogs.filter((c) => !c.isAnswered && c.callStatus === 'BUSY').length },
                                            { name: 'رد شده', value: dateFilteredCallLogs.filter((c) => !c.isAnswered && c.callStatus === 'REJECTED').length },
                                        ].filter(item => item.value > 0)}
                                        margin={{ top: 20, right: 30, left: 0, bottom: 5 }}
                                    >
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#64748b'}} />
                                        <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10, fill: '#94a3b8'}} />
                                        <Tooltip content={<CustomTooltip />} cursor={{fill: 'transparent'}} />
                                        <Bar dataKey="value" name="تعداد تماس" fill="#0ea5e9" radius={[4, 4, 0, 0]} barSize={40}>
                                            {
                                                [
                                                    { name: 'پاسخ داده شده', value: dateFilteredCallLogs.filter((c) => c.isAnswered).length },
                                                    { name: 'بدون پاسخ', value: dateFilteredCallLogs.filter((c) => !c.isAnswered && c.callStatus === 'NO_ANSWER').length },
                                                    { name: 'از دست رفته', value: dateFilteredCallLogs.filter((c) => !c.isAnswered && c.callStatus === 'MISSED').length },
                                                    { name: 'مشغول', value: dateFilteredCallLogs.filter((c) => !c.isAnswered && c.callStatus === 'BUSY').length },
                                                    { name: 'رد شده', value: dateFilteredCallLogs.filter((c) => !c.isAnswered && c.callStatus === 'REJECTED').length },
                                                ].filter(item => item.value > 0).map((entry, index) => (
                                                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                                ))
                                            }
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </div>

                        <div className="bg-white dark:bg-slate-800 p-6 rounded-[32px] shadow-sm border border-slate-100 dark:border-slate-700">
                            <h3 className="text-lg font-black text-slate-800 dark:text-white mb-6 flex items-center gap-2">
                                <PhoneCall className="w-5 h-5 text-indigo-500" />
                                ترکیب تماس‌های ورودی و خروجی
                            </h3>
                            <div className="h-[300px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie
                                            data={[
                                                { name: 'تماس خروجی (توسط کارشناس)', value: callLogsTotals.outbound },
                                                { name: 'تماس ورودی (از سمت مشتری)', value: callLogsTotals.inbound }
                                            ].filter((item) => item.value > 0)}
                                            cx="50%"
                                            cy="50%"
                                            innerRadius={60}
                                            outerRadius={100}
                                            paddingAngle={5}
                                            dataKey="value"
                                        >
                                            <Cell fill="#8b5cf6" />
                                            <Cell fill="#f43f5e" />
                                        </Pie>
                                        <Tooltip content={<CustomTooltip />} />
                                    </PieChart>
                                </ResponsiveContainer>
                            </div>
                        </div>
                    </div>

                    {/* Dedicated CRM & VoIP Call Logs Table & Separation Section */}
                    <div className="bg-white dark:bg-slate-800 rounded-[32px] p-6 shadow-sm border border-slate-100 dark:border-slate-700">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                            <div>
                                <h3 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                                    <Phone className="w-5 h-5 text-sky-500" />
                                    تفکیک و جزئیات لاگ تماس‌های مشتریان
                                </h3>
                                <p className="text-xs text-slate-400 mt-1 font-bold">
                                    جداسازی تماس‌های بی‌پاسخ و در انتظار پیگیری از تماس‌های پاسخ داده شده، ورودی و خروجی
                                </p>
                            </div>

                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                {/* Operator / Responder Filter */}
                                <select
                                    value={operatorFilter}
                                    onChange={(e) => {
                                        setOperatorFilter(e.target.value);
                                        setCallLogsVisibleCount(50);
                                    }}
                                    className="px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600 rounded-xl outline-none text-slate-800 dark:text-slate-200 cursor-pointer"
                                >
                                    <option value="">همه کارشناسان / پاسخگویان</option>
                                    {availableCallResponders.map((r) => (
                                        <option key={r.key} value={r.key}>
                                            {r.name}
                                        </option>
                                    ))}
                                </select>

                                {/* Search Box */}
                                <div className="relative w-full sm:w-64">
                                    <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="text"
                                        value={callLogsSearch}
                                        onChange={(e) => {
                                            setCallLogsSearch(e.target.value);
                                            setCallLogsVisibleCount(50);
                                        }}
                                        placeholder="جستجوی شماره، نام مشتری، کارشناس..."
                                        className="w-full pl-3 pr-10 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600 rounded-xl outline-none focus:ring-2 focus:ring-sky-500/20 text-slate-800 dark:text-slate-200 placeholder:text-slate-400"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Filter Tabs */}
                        <div className="flex flex-wrap items-center gap-2 mb-6 pb-4 border-b border-slate-100 dark:border-slate-700/60">
                            {[
                                { id: 'all', label: 'همه تماس‌ها', count: callLogsTotals.total },
                                { id: 'new', label: '⏳ تماس‌های جدید (بی‌پاسخ / پیگیری)', count: callLogsTotals.newCalls },
                                { id: 'answered', label: '✓ پاسخ داده شده', count: callLogsTotals.answered },
                                { id: 'outbound', label: '📤 خروجی', count: callLogsTotals.outbound },
                                { id: 'inbound', label: '📥 ورودی', count: callLogsTotals.inbound },
                            ].map(tab => (
                                <button
                                    key={tab.id}
                                    onClick={() => {
                                        setCallLogsFilter(tab.id as any);
                                        setCallLogsVisibleCount(50);
                                    }}
                                    className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
                                        callLogsFilter === tab.id
                                            ? 'bg-sky-600 text-white shadow-md shadow-sky-600/20'
                                            : 'bg-slate-100 dark:bg-slate-700/50 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                                    }`}
                                >
                                    <span>{tab.label}</span>
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
                                        callLogsFilter === tab.id
                                            ? 'bg-white/20 text-white'
                                            : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                    }`}>
                                        {tab.count.toLocaleString('fa-IR')}
                                    </span>
                                </button>
                            ))}
                        </div>

                        {/* Call Logs Table */}
                        <div className="overflow-x-auto">
                            <table className="w-full text-right text-xs">
                                <thead>
                                    <tr className="border-b border-slate-100 dark:border-slate-700/60 text-slate-400 font-bold">
                                        <th className="py-3 px-3">جهت تماس</th>
                                        <th className="py-3 px-3">شماره تماس / مخاطب</th>
                                        <th className="py-3 px-3">کارشناس مسئول</th>
                                        <th className="py-3 px-3">وضعیت تماس</th>
                                        <th className="py-3 px-3">مدت مکالمه / انتظار</th>
                                        <th className="py-3 px-3">تاریخ و زمان (شمسی)</th>
                                        <th className="py-3 px-3">جزئیات و پرونده</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60">
                                    {filteredCallLogsList.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="py-12 text-center text-slate-400 font-bold">
                                                {isBatchAnalyticsLoading
                                                    ? 'در حال بارگذاری تماس‌های VoIP مشتریان...'
                                                    : 'هیچ تماسی در این بخش یافت نشد. می‌توانید از دکمه «دریافت ۵۰ تماس VoIP جدید» در بالا استفاده کنید.'}
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredCallLogsList.slice(0, callLogsVisibleCount).map((call, idx) => {
                                            const isOutbound = call.callType === 'OUTBOUND';
                                            const durationText = call.durationSec > 0
                                                ? `${Math.floor(call.durationSec / 60)}:${(call.durationSec % 60).toString().padStart(2, '0')}`
                                                : 'بدون مکالمه';
                                            const matchedLead = call.userId
                                                ? users.find((u) => Number(u.id) === Number(call.userId))
                                                : call.customerPhone10
                                                ? users.find((u) => normalizePhone10(u.Number) === call.customerPhone10)
                                                : undefined;

                                            return (
                                                <tr key={call.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-700/20 transition-colors">
                                                    {/* Direction */}
                                                    <td className="py-3 px-3">
                                                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black ${
                                                            isOutbound
                                                                ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400'
                                                                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
                                                        }`}>
                                                            {isOutbound ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownLeft className="w-3 h-3" />}
                                                            {isOutbound ? 'خروجی' : 'ورودی'}
                                                        </span>
                                                    </td>

                                                    {/* Phone / Caller */}
                                                    <td className="py-3 px-3">
                                                        <div className="font-mono font-bold text-slate-800 dark:text-slate-200" dir="ltr">
                                                            {call.customerFormatted}
                                                        </div>
                                                        {call.customerName && (
                                                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold mt-0.5">
                                                                {call.customerName}
                                                            </div>
                                                        )}
                                                    </td>

                                                    {/* Agent */}
                                                    <td className="py-3 px-3 font-bold text-slate-700 dark:text-slate-300">
                                                        {call.agentName}
                                                    </td>

                                                    {/* Status Badge */}
                                                    <td className="py-3 px-3">
                                                        {call.isAnswered ? (
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                                                                <Check className="w-3 h-3" />
                                                                پاسخ داده شده
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800">
                                                                <Clock className="w-3 h-3" />
                                                                تماس جدید (بی‌پاسخ)
                                                            </span>
                                                        )}
                                                    </td>

                                                    {/* Duration & Wait */}
                                                    <td className="py-3 px-3">
                                                        <div className="font-mono font-bold text-slate-700 dark:text-slate-300">
                                                            {durationText}
                                                        </div>
                                                        {call.waitSec > 0 && (
                                                            <div className="inline-flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">
                                                                <Hourglass className="w-2.5 h-2.5" />
                                                                <span>صف: {call.waitSec.toLocaleString('fa-IR')} ثانیه</span>
                                                            </div>
                                                        )}
                                                    </td>

                                                    {/* Solar Date / Time */}
                                                    <td className="py-3 px-3 font-mono text-slate-500 text-[11px]">
                                                        {call.dateDisplay}
                                                    </td>

                                                    {/* Notes & File Button */}
                                                    <td className="py-3 px-3">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="text-slate-500 max-w-[200px] truncate" title={call.notes || call.disconnectionCause || ''}>
                                                                {call.notes || call.disconnectionCause || '-'}
                                                            </span>
                                                            {matchedLead && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleViewCustomerDetails(matchedLead)}
                                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-sky-50 dark:bg-slate-700 dark:hover:bg-sky-900/40 text-slate-700 dark:text-slate-200 hover:text-sky-700 text-[10px] font-bold shrink-0 cursor-pointer"
                                                                >
                                                                    <Eye className="w-3 h-3" />
                                                                    <span>پرونده</span>
                                                                </button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {filteredCallLogsList.length > callLogsVisibleCount && (
                            <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 font-bold">
                                <span>
                                    نمایش {Math.min(callLogsVisibleCount, filteredCallLogsList.length).toLocaleString('fa-IR')} تماس از مجموع {filteredCallLogsList.length.toLocaleString('fa-IR')} تماس
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setCallLogsVisibleCount((v) => v + 50)}
                                    className="px-4 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-black transition cursor-pointer"
                                >
                                    نمایش ۵۰ تماس بیشتر
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Dedicated Unanswered / Missed Calls Analytics Tab */}
            {activeSubTab === 'missedCalls' && (
                <div className="space-y-4">
                    {serverUnanswered && (
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 bg-white dark:bg-slate-800 p-4 rounded-[24px] border border-rose-100 dark:border-slate-700 shadow-sm">
                            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/50">
                                <p className="text-[10px] font-bold text-slate-500">کل تماس‌های دیتابیس</p>
                                <p className="text-lg font-black font-mono text-slate-800 dark:text-white">{serverUnanswered.totals.totalCalls.toLocaleString('fa-IR')}</p>
                            </div>
                            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30">
                                <p className="text-[10px] font-bold text-rose-600">کل بی‌پاسخ‌ها</p>
                                <p className="text-lg font-black font-mono text-rose-700 dark:text-rose-300">{serverUnanswered.totals.unanswered.toLocaleString('fa-IR')}</p>
                            </div>
                            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30">
                                <p className="text-[10px] font-bold text-amber-600">ورودی بی‌پاسخ</p>
                                <p className="text-lg font-black font-mono text-amber-700 dark:text-amber-300">{serverUnanswered.totals.inboundUnanswered.toLocaleString('fa-IR')}</p>
                            </div>
                            <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/30">
                                <p className="text-[10px] font-bold text-sky-600">خروجی بی‌پاسخ</p>
                                <p className="text-lg font-black font-mono text-sky-700 dark:text-sky-300">{serverUnanswered.totals.outboundUnanswered.toLocaleString('fa-IR')}</p>
                            </div>
                            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30">
                                <p className="text-[10px] font-bold text-emerald-600">ساعات کاری / غیرکاری</p>
                                <p className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-300">
                                    {serverUnanswered.totals.workingHoursUnanswered.toLocaleString('fa-IR')} / {serverUnanswered.totals.offHoursUnanswered.toLocaleString('fa-IR')}
                                </p>
                            </div>
                            <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30">
                                <p className="text-[10px] font-bold text-indigo-600">میانگین انتظار</p>
                                <p className="text-lg font-black font-mono text-indigo-700 dark:text-indigo-300">{serverUnanswered.totals.avgWaitSec.toLocaleString('fa-IR')} ثانیه</p>
                            </div>
                        </div>
                    )}
                <UnansweredCallsReportPanel
                    normalizedCallLogs={normalizedCallLogs}
                    users={users}
                    dateRange={reportsDateRange}
                    loadedVoipPhonesCount={Object.keys(telephonyLogsByPhone10).length}
                    totalVoipScopeCount={voipScopeUsers.length}
                    isBatchLoading={isBatchAnalyticsLoading}
                    batchProgress={batchAnalyticsProgress}
                    onLoadNextVoipBatch={loadNextVoipBatchAnalytics}
                    onLoadAllVoip={loadAllVoipAnalytics}
                    onViewCustomerDetails={handleViewCustomerDetails}
                    onShowToast={showToast}
                />
                </div>
            )}

            {/* Comprehensive Customer Survey Report Tab (Moved from CRM) */}
            {activeSubTab === 'surveyReport' && (
                <CustomerSurveyReportPanel
                    users={users}
                    allFilteredUsers={users}
                    customerJournals={customerJournals}
                    dateRange={reportsDateRange}
                    activeDateRangeLabel={reportsDateRange?.label}
                    isLoadingJournals={isRefreshingJournals}
                    onRefreshJournals={handleRefreshJournals}
                    onOpenCustomerSurvey={(user) => handleViewCustomerDetails(user, 'SURVEYS')}
                />
            )}

            {/* Open Complaints & SLA Delay Report Tab */}
            {activeSubTab === 'complaintsSla' && (
                <ComplaintsSlaReportPanel
                    users={users}
                    staffUsers={staffUsers}
                    currentUser={loggedInUser}
                    onOpenCustomerComplaints={(user) => handleViewCustomerDetails(user, 'REQUESTS_COMPLAINTS')}
                />
            )}

            {/* Lead Detail Modal when clicking پرونده inside VoIP Analytics, Surveys, or Call Logs */}
            {isDetailModalOpen && (
                <LeadDetailHistoryModal
                    isOpen={isDetailModalOpen}
                    onClose={() => {
                        setIsDetailModalOpen(false);
                        setSelectedLead(null);
                        setModalFullUser(null);
                        setModalMessages([]);
                        setModalInitialTab('COMBINED_HISTORY');
                    }}
                    lead={selectedLead}
                    fullUserDetails={modalFullUser}
                    messages={modalMessages}
                    isLoading={modalLoading}
                    error={modalError}
                    onSendMessage={handleSendModalMessage}
                    onRegisterOrder={() => {
                        showToast('برای ثبت سفارش خرید جدید می‌توانید از بخش CRM یا سفارشات اقدام نمایید.', 'success');
                    }}
                    onEdit={() => {}}
                    initialTab={modalInitialTab}
                    cars={cars}
                    conditions={conditions}
                    loggedInUser={loggedInUser}
                    staffUsers={staffUsers}
                    onTelephonyLogsLoaded={handleTelephonyLogsLoadedFromModal}
                    dateRange={activeSubTab === 'voipAnalytics' ? voipDateRange : reportsDateRange}
                    onStatusChange={handleModalStatusChange}
                    onUserUpdate={(updatedUser) => {
                        setUsers((prev) => {
                            const nextUsers = prev.map((u) => (u.id === updatedUser.id ? updatedUser : u));
                            if (crmSnapshotRef.current) {
                                const nextSnap = { ...crmSnapshotRef.current, users: nextUsers, updatedAtMs: Date.now() };
                                crmSnapshotRef.current = nextSnap;
                                saveReportsCrmSnapshot(nextSnap);
                            }
                            return nextUsers;
                        });
                        setModalFullUser((prev) => (prev && prev.id === updatedUser.id ? updatedUser : prev));
                        setSelectedLead((prev) => (prev && prev.id === updatedUser.id ? updatedUser : prev));
                    }}
                />
            )}

            {/* Success/Error Toast Notification */}
            {toast && (
                <div className="fixed bottom-6 left-6 z-50 flex items-center gap-2 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-2xl text-xs font-bold animate-slide-up border border-slate-700">
                    {toast.type === 'success' ? (
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                        <span className="text-red-400 shrink-0">⚠️</span>
                    )}
                    <span>{toast.message}</span>
                </div>
            )}
        </div>
    );
};

export default ReportsPage;

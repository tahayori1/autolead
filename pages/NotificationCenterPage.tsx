import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { MyProfile } from '../types';
import {
    deleteServerMessagingTemplate,
    fetchMessagingRecipients,
    getMessagingConfig,
    getMessagingRules,
    getServerMessagingLogs,
    getServerMessagingTemplates,
    saveServerMessagingTemplate,
    sendBaleSafirBulk,
    sendBaleSafirSingle,
    sendSmsBulk,
    sendSmsSingle,
    type DirectoryRecipient,
    type MessagingConfigPublic,
    type MessagingRule,
    type ServerMessageLog,
    type ServerMessageTemplate
} from '../services/messagingClient';
import { RulesBuilderTab } from '../components/messaging/RulesBuilderTab';
import { MessagingSettingsTab } from '../components/messaging/MessagingSettingsTab';
import { SystemAlertsTab } from '../components/messaging/SystemAlertsTab';
import { UnifiedInboxTab } from '../components/social/UnifiedInboxTab';
import { ChannelsBroadcastTab } from '../components/social/ChannelsBroadcastTab';
import { WhatsAppConnectTab } from '../components/social/WhatsAppConnectTab';
import { BotAutomationTab } from '../components/social/BotAutomationTab';
import { SiteChatboxTab } from '../components/social/SiteChatboxTab';
import {
    fetchPwaInbox,
    markPwaNotificationRead,
    requestBrowserNotificationPermission,
    showDesktopNotification,
    type PwaNotificationItem,
} from '../services/pwaNotificationClient';
import { getApiBaseUrl } from '../utils/runtimeConfig';
import {
    Bell,
    Bot,
    CheckCircle2,
    Clock,
    FileText,
    KeyRound,
    Loader2,
    MessageSquare,
    Plus,
    RefreshCw,
    Search,
    Send,
    Settings,
    SlidersHorizontal,
    Sparkles,
    Trash2,
    UserCheck,
    Users,
    X,
    XCircle
} from 'lucide-react';

interface NotificationCenterPageProps {
    isAdmin?: boolean;
    loggedInUser?: MyProfile | null;
}

type ActiveTab = 'SEND' | 'INBOX' | 'CHANNELS' | 'WHATSAPP' | 'AUTOMATION' | 'CHATBOX' | 'SYSTEM_ALERTS' | 'PWA_NOTIFICATIONS' | 'RULES' | 'LOGS' | 'TEMPLATES' | 'SETTINGS';
type SendChannel = 'bale' | 'sms' | 'both';
type SendMode = 'single' | 'bulk' | 'otp';
type SendAudience = 'custom' | 'crm_customers' | 'staff';

const QUICK_VARS = [
    { tag: '{fullName}', label: 'نام کامل' },
    { tag: '{phone}', label: 'شماره موبایل' },
    { tag: '{carModel}', label: 'مدل خودرو' },
    { tag: '{status}', label: 'وضعیت' },
    { tag: '{date}', label: 'تاریخ امروز' }
];

const parseBulkPhones = (raw: string): Array<{ phone: string; name?: string }> => {
    const tokens = raw
        .split(/[\n,;]+/)
        .map((t) => t.trim())
        .filter(Boolean);
    const seen = new Set<string>();
    const out: Array<{ phone: string; name?: string }> = [];
    for (const token of tokens) {
        const cleaned = token.replace(/[^\d+]/g, '');
        if (!cleaned || cleaned.length < 10) continue;
        if (seen.has(cleaned)) continue;
        seen.add(cleaned);
        out.push({ phone: cleaned });
    }
    return out;
};

const generateOtpCode = (): string => {
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
        const buf = new Uint32Array(1);
        window.crypto.getRandomValues(buf);
        return String(100000 + (buf[0] % 900000));
    }
    return String(Math.floor(100000 + Date.now() % 900000));
};

import { formatTehranDateTime } from '../utils/tehranTime';

const formatDateTime = (iso?: string | null) => {
    return formatTehranDateTime(iso);
};

const NotificationCenterPage: React.FC<NotificationCenterPageProps> = ({ isAdmin = false, loggedInUser }) => {
    const [activeTab, setActiveTab] = useState<ActiveTab>('SEND');
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

    const [config, setConfig] = useState<MessagingConfigPublic | null>(null);
    const [rules, setRules] = useState<MessagingRule[]>([]);
    const [templates, setTemplates] = useState<ServerMessageTemplate[]>([]);
    const [logs, setLogs] = useState<ServerMessageLog[]>([]);
    const [loadingMeta, setLoadingMeta] = useState(false);

    // PWA Notification Center & Intranet Stream state
    const [pwaInbox, setPwaInbox] = useState<PwaNotificationItem[]>([]);
    const [browserPerm, setBrowserPerm] = useState<NotificationPermission>(
        typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
    );
    const [pwaFilter, setPwaFilter] = useState<string>('ALL');
    const [loadingPwa, setLoadingPwa] = useState<boolean>(false);

    const loadPwaInbox = useCallback(async () => {
        const username = loggedInUser?.username || '';
        if (!username) return;
        setLoadingPwa(true);
        try {
            const items = await fetchPwaInbox(username);
            setPwaInbox(items);
        } catch {
            // ignore
        } finally {
            setLoadingPwa(false);
        }
    }, [loggedInUser?.username]);

    useEffect(() => {
        void loadPwaInbox();
        const username = loggedInUser?.username || '';
        if (!username) return;

        const base = getApiBaseUrl();
        const es = new EventSource(`${base}/pwa/notifications/stream?username=${encodeURIComponent(username)}`);

        es.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                if (data && data.title && data.body) {
                    const newItem: PwaNotificationItem = {
                        id: data.id || `pwan-${Date.now()}`,
                        channel: data.channel || 'SYSTEM',
                        title: data.title,
                        body: data.body,
                        isRead: false,
                        createdAt: data.createdAt || new Date().toISOString(),
                    };
                    setPwaInbox((prev) => [newItem, ...prev]);
                    showDesktopNotification(newItem.title, newItem.body);
                }
            } catch {
                // heartbeat or ping
            }
        };

        return () => {
            es.close();
        };
    }, [loggedInUser?.username, loadPwaInbox]);

    const handleEnableBrowserPerm = async () => {
        const granted = await requestBrowserNotificationPermission();
        setBrowserPerm(typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default');
        if (granted) {
            showToast('اعلان‌های مرورگر با موفقیت فعال شد.', 'success');
        } else {
            showToast('اجازه دسترسی به اعلان‌ها صادر نشد یا مسدود است.', 'error');
        }
    };

    const handleMarkPwaRead = async (id?: string, markAll?: boolean) => {
        const username = loggedInUser?.username || '';
        if (!username) return;
        try {
            await markPwaNotificationRead(username, id, markAll);
            if (markAll) {
                setPwaInbox((prev) => prev.map((i) => ({ ...i, isRead: true })));
            } else if (id) {
                setPwaInbox((prev) => prev.map((i) => (i.id === id ? { ...i, isRead: true } : i)));
            }
        } catch {
            // ignore
        }
    };

    // Send Tab state
    const [channel, setChannel] = useState<SendChannel>('bale');
    const [mode, setMode] = useState<SendMode>('single');
    const [audience, setAudience] = useState<SendAudience>('custom');
    const [botIdChoice, setBotIdChoice] = useState<'default' | 'secondary' | 'custom'>('default');
    const [customBotId, setCustomBotId] = useState('');

    const [singlePhone, setSinglePhone] = useState('');
    const [singleName, setSingleName] = useState('');
    const [bulkPhonesText, setBulkPhonesText] = useState('');
    const [messageText, setMessageText] = useState('');
    const [otpCode, setOtpCode] = useState('');
    const [sending, setSending] = useState(false);
    const [sendSummary, setSendSummary] = useState<{
        title: string;
        total: number;
        sent: number;
        failed: number;
        details: Array<{ channel: string; phone: string; ok: boolean; error?: string }>;
    } | null>(null);

    // Directory search & selection
    const [dirQuery, setDirQuery] = useState('');
    const [dirItems, setDirItems] = useState<DirectoryRecipient[]>([]);
    const [dirLoading, setDirLoading] = useState(false);
    const [selectedRecipients, setSelectedRecipients] = useState<Map<string, DirectoryRecipient>>(new Map());

    // Logs filters
    const [logChannelFilter, setLogChannelFilter] = useState('');
    const [logKindFilter, setLogKindFilter] = useState('');
    const [logStatusFilter, setLogStatusFilter] = useState('');
    const [loadingLogs, setLoadingLogs] = useState(false);

    // Templates state
    const [tplTitle, setTplTitle] = useState('');
    const [tplCategory, setTplCategory] = useState('عمومی');
    const [tplChannel, setTplChannel] = useState<'ALL' | 'BALE' | 'SMS'>('ALL');
    const [tplContent, setTplContent] = useState('');
    const [savingTpl, setSavingTpl] = useState(false);
    const [confirmDeleteTplId, setConfirmDeleteTplId] = useState<string | null>(null);

    const showToast = useCallback((message: string, type: 'success' | 'error') => {
        setToast({ message, type });
    }, []);

    useEffect(() => {
        if (!toast) return;
        const t = setTimeout(() => setToast(null), 4000);
        return () => clearTimeout(t);
    }, [toast]);

    const loadConfig = useCallback(async () => {
        try {
            const cfg = await getMessagingConfig();
            setConfig(cfg);
        } catch (err) {
            console.error('Failed to load messaging config:', err);
        }
    }, []);

    const loadRules = useCallback(async () => {
        try {
            const list = await getMessagingRules();
            setRules(Array.isArray(list) ? list : []);
        } catch (err) {
            console.error('Failed to load messaging rules:', err);
        }
    }, []);

    const loadTemplates = useCallback(async () => {
        try {
            const list = await getServerMessagingTemplates();
            setTemplates(Array.isArray(list) ? list : []);
        } catch (err) {
            console.error('Failed to load templates:', err);
        }
    }, []);

    const loadLogs = useCallback(async () => {
        setLoadingLogs(true);
        try {
            const list = await getServerMessagingLogs({
                channel: logChannelFilter || undefined,
                kind: logKindFilter || undefined,
                status: logStatusFilter || undefined
            });
            setLogs(Array.isArray(list) ? list : []);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در دریافت تاریخچه ارسال‌ها', 'error');
        } finally {
            setLoadingLogs(false);
        }
    }, [logChannelFilter, logKindFilter, logStatusFilter, showToast]);

    const loadAllMeta = useCallback(async () => {
        setLoadingMeta(true);
        await Promise.all([loadConfig(), loadRules(), loadTemplates()]);
        setLoadingMeta(false);
    }, [loadConfig, loadRules, loadTemplates]);

    useEffect(() => {
        loadAllMeta();
    }, [loadAllMeta]);

    useEffect(() => {
        if (activeTab === 'LOGS') {
            loadLogs();
        }
    }, [activeTab, loadLogs]);

    // Fetch CRM / Staff directory when audience changes
    useEffect(() => {
        if (audience === 'custom') return;
        let cancelled = false;
        const timer = setTimeout(async () => {
            setDirLoading(true);
            try {
                const rows = await fetchMessagingRecipients(audience, dirQuery);
                if (!cancelled) setDirItems(Array.isArray(rows) ? rows : []);
            } catch (err) {
                if (!cancelled) {
                    setDirItems([]);
                    showToast(err instanceof Error ? err.message : 'خطا در دریافت مخاطبین', 'error');
                }
            } finally {
                if (!cancelled) setDirLoading(false);
            }
        }, 250);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [audience, dirQuery, showToast]);

    const resolvedBotId = useMemo<number | null>(() => {
        if (botIdChoice === 'secondary' && config?.secondaryBotId) return config.secondaryBotId;
        if (botIdChoice === 'custom') {
            const n = Number(customBotId.trim());
            return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
        }
        return config?.safirBotId || null;
    }, [botIdChoice, customBotId, config]);

    const toggleRecipient = (item: DirectoryRecipient) => {
        setSelectedRecipients((prev) => {
            const next = new Map(prev);
            const key = String(item.phone);
            if (mode === 'single' || mode === 'otp') {
                next.clear();
                next.set(key, item);
                setSinglePhone(item.phone);
                setSingleName(item.name);
            } else if (next.has(key)) {
                next.delete(key);
            } else {
                next.set(key, item);
            }
            return next;
        });
    };

    const selectAllVisible = () => {
        setSelectedRecipients((prev) => {
            const next = new Map(prev);
            dirItems.forEach((item) => {
                if (item.phone) next.set(String(item.phone), item);
            });
            return next;
        });
    };

    const clearSelectedRecipients = () => {
        setSelectedRecipients(new Map());
    };

    const effectiveBulkRecipients = useMemo(() => {
        const map = new Map<string, { phone: string; name?: string }>();
        selectedRecipients.forEach((item) => {
            map.set(item.phone, { phone: item.phone, name: item.name });
        });
        parseBulkPhones(bulkPhonesText).forEach((entry) => {
            if (!map.has(entry.phone)) map.set(entry.phone, entry);
        });
        return Array.from(map.values());
    }, [selectedRecipients, bulkPhonesText]);

    const handleSendSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSendSummary(null);

        if (mode === 'single' || mode === 'otp') {
            const targetPhone = singlePhone.trim();
            if (!targetPhone) {
                showToast('لطفاً شماره موبایل گیرنده را وارد یا از لیست انتخاب کنید.', 'error');
                return;
            }
            if (mode === 'single' && !messageText.trim()) {
                showToast('متن پیام نمی‌تواند خالی باشد.', 'error');
                return;
            }
            if (mode === 'otp' && !/^\d{4,8}$/.test(otpCode.trim())) {
                showToast('کد یکبار مصرف باید بین ۴ تا ۸ رقم عددی باشد.', 'error');
                return;
            }

            setSending(true);
            const details: Array<{ channel: string; phone: string; ok: boolean; error?: string }> = [];
            let sent = 0;
            let failed = 0;

            try {
                if (channel === 'bale' || channel === 'both') {
                    try {
                        await sendBaleSafirSingle({
                            phone: targetPhone,
                            recipientName: singleName.trim() || undefined,
                            text: mode === 'single' ? messageText.trim() : undefined,
                            otp: mode === 'otp' ? otpCode.trim() : undefined,
                            botId: resolvedBotId
                        });
                        sent++;
                        details.push({ channel: 'بله', phone: targetPhone, ok: true });
                    } catch (err) {
                        failed++;
                        details.push({
                            channel: 'بله',
                            phone: targetPhone,
                            ok: false,
                            error: err instanceof Error ? err.message : 'خطای نامشخص'
                        });
                    }
                }

                if (channel === 'sms' || channel === 'both') {
                    try {
                        await sendSmsSingle({
                            phone: targetPhone,
                            recipientName: singleName.trim() || undefined,
                            message: mode === 'single' ? messageText.trim() : undefined,
                            otp: mode === 'otp' ? otpCode.trim() : undefined
                        });
                        sent++;
                        details.push({ channel: 'پیامک', phone: targetPhone, ok: true });
                    } catch (err) {
                        failed++;
                        details.push({
                            channel: 'پیامک',
                            phone: targetPhone,
                            ok: false,
                            error: err instanceof Error ? err.message : 'خطای نامشخص'
                        });
                    }
                }

                setSendSummary({
                    title: mode === 'otp' ? 'نتیجه ارسال کد OTP' : 'نتیجه ارسال تکی',
                    total: details.length,
                    sent,
                    failed,
                    details
                });

                if (sent > 0 && failed === 0) {
                    showToast('پیام با موفقیت ارسال شد.', 'success');
                } else if (sent > 0) {
                    showToast(`${sent} ارسال موفق و ${failed} ارسال ناموفق بود.`, 'error');
                } else {
                    showToast('ارسال پیام با خطا مواجه شد.', 'error');
                }
            } finally {
                setSending(false);
            }
            return;
        }

        // Bulk send mode
        if (effectiveBulkRecipients.length === 0) {
            showToast('حداقل یک گیرنده برای ارسال انبوه انتخاب یا وارد کنید.', 'error');
            return;
        }
        if (effectiveBulkRecipients.length > 500) {
            showToast('حداکثر ظرفیت هر نوبت ارسال انبوه ۵۰۰ شماره است.', 'error');
            return;
        }
        if (!messageText.trim()) {
            showToast('متن پیام انبوه نمی‌تواند خالی باشد.', 'error');
            return;
        }

        setSending(true);
        const details: Array<{ channel: string; phone: string; ok: boolean; error?: string }> = [];
        let total = 0;
        let sent = 0;
        let failed = 0;

        try {
            if (channel === 'bale' || channel === 'both') {
                try {
                    const res = await sendBaleSafirBulk({
                        recipients: effectiveBulkRecipients,
                        message: messageText.trim(),
                        botId: resolvedBotId
                    });
                    total += res.total || 0;
                    sent += res.sent || 0;
                    failed += res.failed || 0;
                    if (Array.isArray(res.results)) {
                        res.results.forEach((r: any) => {
                            if (!r.success && !r.ok) {
                                details.push({
                                    channel: 'بله',
                                    phone: r.phone || r.phone_number || '—',
                                    ok: false,
                                    error: r.error || r.message || 'خطا'
                                });
                            }
                        });
                    }
                } catch (err) {
                    total += effectiveBulkRecipients.length;
                    failed += effectiveBulkRecipients.length;
                    details.push({
                        channel: 'بله',
                        phone: 'کل لیست',
                        ok: false,
                        error: err instanceof Error ? err.message : 'خطای ارسال انبوه بله'
                    });
                }
            }

            if (channel === 'sms' || channel === 'both') {
                try {
                    const res = await sendSmsBulk({
                        recipients: effectiveBulkRecipients,
                        message: messageText.trim()
                    });
                    total += res.total || 0;
                    sent += res.sent || 0;
                    failed += res.failed || 0;
                    if (Array.isArray(res.results)) {
                        res.results.forEach((r: any) => {
                            if (!r.success && !r.ok) {
                                details.push({
                                    channel: 'پیامک',
                                    phone: r.phone || r.number || '—',
                                    ok: false,
                                    error: r.error || r.message || 'خطا'
                                });
                            }
                        });
                    }
                } catch (err) {
                    total += effectiveBulkRecipients.length;
                    failed += effectiveBulkRecipients.length;
                    details.push({
                        channel: 'پیامک',
                        phone: 'کل لیست',
                        ok: false,
                        error: err instanceof Error ? err.message : 'خطای ارسال انبوه پیامک'
                    });
                }
            }

            setSendSummary({
                title: 'خلاصه ارسال انبوه',
                total,
                sent,
                failed,
                details
            });

            if (sent > 0 && failed === 0) {
                showToast(`ارسال انبوه برای ${sent} مخاطب با موفقیت انجام شد.`, 'success');
            } else if (sent > 0) {
                showToast(`${sent} ارسال موفق و ${failed} ارسال ناموفق بود.`, 'error');
            } else {
                showToast('ارسال انبوه ناموفق بود. تنظیمات سرویس را بررسی کنید.', 'error');
            }
        } finally {
            setSending(false);
        }
    };

    const handleSaveTemplate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!tplTitle.trim() || !tplContent.trim()) {
            showToast('عنوان و متن قالب الزامی است.', 'error');
            return;
        }
        setSavingTpl(true);
        try {
            await saveServerMessagingTemplate({
                title: tplTitle.trim(),
                category: tplCategory.trim() || 'عمومی',
                channel: tplChannel,
                content: tplContent.trim()
            });
            setTplTitle('');
            setTplContent('');
            await loadTemplates();
            showToast('قالب پیام با موفقیت ذخیره شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ذخیره قالب', 'error');
        } finally {
            setSavingTpl(false);
        }
    };

    const handleDeleteTemplate = async (id: string) => {
        try {
            await deleteServerMessagingTemplate(id);
            setConfirmDeleteTplId(null);
            await loadTemplates();
            showToast('قالب حذف شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در حذف قالب', 'error');
        }
    };

    const applyTemplate = (content: string) => {
        setMessageText(content);
        setMode((prev) => (prev === 'otp' ? 'single' : prev));
        setActiveTab('SEND');
        showToast('متن قالب در بخش ارسال قرار گرفت.', 'success');
    };

    const channelBadge = (type: ServerMessageLog['type']) => {
        if (type === 'BALE' || type === 'BALE_BOT') {
            return (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                    <Bot className="w-3.5 h-3.5" />
                    {type === 'BALE_BOT' ? 'ربات بله' : 'بله سفیر'}
                </span>
            );
        }
        return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300 text-xs font-bold">
                <MessageSquare className="w-3.5 h-3.5" />
                پیامک
            </span>
        );
    };

    const kindLabel = (kind: ServerMessageLog['kind']) => {
        switch (kind) {
            case 'OTP': return 'رمز یکبار مصرف';
            case 'BULK': return 'انبوه';
            case 'RULE': return 'قانون هوشمند';
            default: return 'تکی';
        }
    };

    const tabs: Array<{ id: ActiveTab; label: string; icon: React.ReactNode; badge?: number; adminOnly?: boolean }> = [
        { id: 'INBOX', label: 'چت یکپارچه', icon: <MessageSquare className="w-4 h-4 text-sky-500" /> },
        { id: 'CHANNELS', label: 'کانال‌ها و انتشار', icon: <Send className="w-4 h-4 text-indigo-500" /> },
        { id: 'WHATSAPP', label: 'واتساپ من', icon: <Bot className="w-4 h-4 text-emerald-500" /> },
        { id: 'AUTOMATION', label: 'ربات و هوش مصنوعی', icon: <Sparkles className="w-4 h-4 text-amber-500" /> },
        { id: 'CHATBOX', label: 'چت‌باکس سایت', icon: <MessageSquare className="w-4 h-4" /> },
        { id: 'SEND', label: 'ارسال تکی، انبوه و OTP', icon: <Send className="w-4 h-4" /> },
        { id: 'PWA_NOTIFICATIONS', label: 'اعلان‌های مرورگر (PWA)', icon: <Bell className="w-4 h-4 text-sky-500" />, badge: pwaInbox.filter((i) => !i.isRead).length || undefined },
        { id: 'SYSTEM_ALERTS', label: 'هشدارهای سیستم و نظرسنجی تماس', icon: <Bell className="w-4 h-4" />, adminOnly: true },
        { id: 'RULES', label: 'قوانین و شرط‌های هوشمند', icon: <SlidersHorizontal className="w-4 h-4" />, badge: rules.length || undefined },
        { id: 'LOGS', label: 'تاریخچه ارسال‌ها', icon: <Clock className="w-4 h-4" /> },
        { id: 'TEMPLATES', label: 'قالب‌های پیام', icon: <FileText className="w-4 h-4" />, badge: templates.length || undefined },
        { id: 'SETTINGS', label: 'تنظیمات بله و پیامک', icon: <Settings className="w-4 h-4" />, adminOnly: true }
    ];

    const visibleTabs = tabs.filter((t) => !t.adminOnly || isAdmin);

    return (
        <div className="space-y-5 pb-10" dir="rtl">
            {/* Toast */}
            {toast && (
                <div
                    className={`fixed bottom-5 left-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-bold transition-all ${
                        toast.type === 'success'
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-rose-600 text-white border-rose-500'
                    }`}
                    role="status"
                >
                    {toast.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                    <span>{toast.message}</span>
                    <button
                        type="button"
                        onClick={() => setToast(null)}
                        className="p-0.5 hover:bg-white/20 rounded"
                        aria-label="بستن"
                    >
                        <X className="w-3.5 h-3.5" />
                    </button>
                </div>
            )}

            {/* Header */}
            <header className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-xs">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <div className="p-3 rounded-2xl bg-sky-600 text-white shadow-sm shrink-0">
                            <Bell className="w-6 h-6" />
                        </div>
                        <div>
                            <h1 className="text-xl font-bold text-slate-800 dark:text-white">
                                پیام‌رسان هوشمند
                            </h1>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                ارسال تکی، انبوه، کد یکبار مصرف (OTP) و پیام‌های شرطی برای مشتریان CRM و پرسنل از طریق پیام‌رسان بله و پنل پیامکی
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-bold ${
                                config?.safirConfigured
                                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                            }`}
                        >
                            <Bot className="w-3.5 h-3.5" />
                            <span>بله سفیر: {config?.safirConfigured ? 'متصل' : 'نیاز به تنظیم'}</span>
                        </span>
                        <span
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-bold ${
                                config?.smsConfigured
                                    ? 'bg-sky-50 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300'
                                    : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                            }`}
                        >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>پیامک: {config?.smsConfigured ? 'متصل' : 'نیاز به تنظیم'}</span>
                        </span>
                        <button
                            type="button"
                            onClick={loadAllMeta}
                            disabled={loadingMeta}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
                            title="بروزرسانی اطلاعات"
                        >
                            <RefreshCw className={`w-4 h-4 ${loadingMeta ? 'animate-spin' : ''}`} />
                        </button>
                    </div>
                </div>

                {/* Tabs */}
                <div className="flex flex-wrap items-center gap-2 mt-5 pt-4 border-t border-slate-100 dark:border-slate-700">
                    {visibleTabs.map((tab) => {
                        const active = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition border ${
                                    active
                                        ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                                        : 'bg-slate-50 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                                }`}
                            >
                                {tab.icon}
                                <span>{tab.label}</span>
                                {tab.badge !== undefined && (
                                    <span
                                        className={`px-1.5 py-0.5 rounded-md text-[10px] ${
                                            active ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                                        }`}
                                    >
                                        {tab.badge}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </header>

            {/* Unconfigured reminder for admins */}
            {isAdmin && config && !config.safirConfigured && !config.smsConfigured && activeTab !== 'SETTINGS' && (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <p className="text-xs font-bold text-amber-800 dark:text-amber-200">
                        هنوز کلید وب‌سرویس بله سفیر یا پنل پیامکی ثبت نشده است. برای فعال‌سازی ارسال پیام و ورود با OTP، ابتدا تنظیمات اتصال را کامل کنید.
                    </p>
                    <button
                        type="button"
                        onClick={() => setActiveTab('SETTINGS')}
                        className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0"
                    >
                        رفتن به تنظیمات بله و پیامک
                    </button>
                </div>
            )}

            {/* SEND TAB */}
            {activeTab === 'SEND' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <form
                        onSubmit={handleSendSubmit}
                        className="lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-5 shadow-xs"
                    >
                        {/* Channel & Mode */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                                    کانال ارسال
                                </label>
                                <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
                                    {(
                                        [
                                            { id: 'bale', label: 'بله' },
                                            { id: 'sms', label: 'پیامک' },
                                            { id: 'both', label: 'هر دو' }
                                        ] as const
                                    ).map((opt) => (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            onClick={() => setChannel(opt.id)}
                                            className={`py-2 rounded-lg text-xs font-bold transition ${
                                                channel === opt.id
                                                    ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-xs'
                                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                            }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                                    نوع ارسال
                                </label>
                                <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
                                    {(
                                        [
                                            { id: 'single', label: 'تکی' },
                                            { id: 'bulk', label: 'انبوه' },
                                            { id: 'otp', label: 'کد OTP' }
                                        ] as const
                                    ).map((opt) => (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            onClick={() => {
                                                setMode(opt.id);
                                                if (opt.id === 'otp' && !otpCode) {
                                                    setOtpCode(generateOtpCode());
                                                }
                                            }}
                                            className={`py-2 rounded-lg text-xs font-bold transition ${
                                                mode === opt.id
                                                    ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-xs'
                                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                            }`}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* Optional Bot ID selector for Bale */}
                        {(channel === 'bale' || channel === 'both') && (
                            <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/60 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                                        <Bot className="w-4 h-4" />
                                        انتخاب شناسه ربات بله (bot_id)
                                    </span>
                                    <div className="flex items-center gap-2 text-xs">
                                        <button
                                            type="button"
                                            onClick={() => setBotIdChoice('default')}
                                            className={`px-2.5 py-1 rounded-lg font-bold border ${
                                                botIdChoice === 'default'
                                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                            }`}
                                        >
                                            پیش‌فرض {config?.safirBotId ? `(${config.safirBotId})` : ''}
                                        </button>
                                        {config?.secondaryBotId ? (
                                            <button
                                                type="button"
                                                onClick={() => setBotIdChoice('secondary')}
                                                className={`px-2.5 py-1 rounded-lg font-bold border ${
                                                    botIdChoice === 'secondary'
                                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                                }`}
                                            >
                                                ثانویه ({config.secondaryBotId})
                                            </button>
                                        ) : null}
                                        <button
                                            type="button"
                                            onClick={() => setBotIdChoice('custom')}
                                            className={`px-2.5 py-1 rounded-lg font-bold border ${
                                                botIdChoice === 'custom'
                                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                            }`}
                                        >
                                            دلخواه
                                        </button>
                                    </div>
                                </div>
                                {botIdChoice === 'custom' && (
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        value={customBotId}
                                        onChange={(e) => setCustomBotId(e.target.value.replace(/[^\d]/g, ''))}
                                        placeholder="شناسه عددی ربات بله (bot_id)"
                                        dir="ltr"
                                        className="w-full px-3 py-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-sm font-mono text-slate-800 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                                    />
                                )}
                            </div>
                        )}

                        {/* Audience selector */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                                منبع گیرندگان
                            </label>
                            <div className="grid grid-cols-3 gap-2">
                                {(
                                    [
                                        { id: 'custom', label: 'شماره دلخواه', icon: <Send className="w-3.5 h-3.5" /> },
                                        { id: 'crm_customers', label: 'مشتریان CRM', icon: <Users className="w-3.5 h-3.5" /> },
                                        { id: 'staff', label: 'پرسنل سیستم', icon: <UserCheck className="w-3.5 h-3.5" /> }
                                    ] as const
                                ).map((opt) => (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                            setAudience(opt.id);
                                            setDirQuery('');
                                        }}
                                        className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border text-xs font-bold transition ${
                                            audience === opt.id
                                                ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-500 text-sky-700 dark:text-sky-300'
                                                : 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                                        }`}
                                    >
                                        {opt.icon}
                                        <span>{opt.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Recipient input based on mode */}
                        {mode === 'single' || mode === 'otp' ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                                        شماره موبایل گیرنده (الزامی)
                                    </label>
                                    <input
                                        type="tel"
                                        value={singlePhone}
                                        onChange={(e) => setSinglePhone(e.target.value)}
                                        placeholder="09123456789 یا 989123456789"
                                        dir="ltr"
                                        required
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                                        نام گیرنده (اختیاری)
                                    </label>
                                    <input
                                        type="text"
                                        value={singleName}
                                        onChange={(e) => setSingleName(e.target.value)}
                                        placeholder="مثال: علی محمدی"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                                    />
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                        شماره‌های اضافی (هر شماره در یک خط یا جدا شده با ویرگول)
                                    </label>
                                    <span className="text-[11px] font-bold text-sky-600 dark:text-sky-400">
                                        مجموع گیرندگان انتخاب‌شده: {effectiveBulkRecipients.length}
                                    </span>
                                </div>
                                <textarea
                                    rows={3}
                                    value={bulkPhonesText}
                                    onChange={(e) => setBulkPhonesText(e.target.value)}
                                    dir="ltr"
                                    placeholder={'09123456789\n09351234567'}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                                />
                                {selectedRecipients.size > 0 && (
                                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60 px-3 py-1.5 rounded-lg">
                                        <span>{selectedRecipients.size} مخاطب از لیست CRM/پرسنل انتخاب شده‌اند.</span>
                                        <button
                                            type="button"
                                            onClick={clearSelectedRecipients}
                                            className="text-rose-600 dark:text-rose-400 font-bold hover:underline"
                                        >
                                            پاک کردن انتخاب‌ها
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* OTP input OR Message body */}
                        {mode === 'otp' ? (
                            <div className="space-y-3 p-4 rounded-xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200 dark:border-sky-800">
                                <div className="flex items-center justify-between gap-2">
                                    <label className="text-xs font-bold text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                                        <KeyRound className="w-4 h-4" />
                                        کد یکبار مصرف (OTP)
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => setOtpCode(generateOtpCode())}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:underline"
                                    >
                                        <Sparkles className="w-3.5 h-3.5" />
                                        تولید کد ۶ رقمی تصادفی
                                    </button>
                                </div>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    value={otpCode}
                                    onChange={(e) => setOtpCode(e.target.value.replace(/[^\d]/g, '').slice(0, 8))}
                                    placeholder="مثال: 123456"
                                    dir="ltr"
                                    required
                                    className="w-full px-4 py-3 rounded-xl border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-center text-lg font-mono tracking-[0.4em] text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                                />
                                <p className="text-[11px] text-sky-700 dark:text-sky-300">
                                    در بله سفیر از ساختار رسمی <span className="font-mono">otp_message</span> استفاده می‌شود و در پنل پیامکی بر اساس الگوی تنظیم‌شده ارسال خواهد شد.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                        متن پیام
                                    </label>
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                        {messageText.length} کاراکتر
                                    </span>
                                </div>
                                <textarea
                                    rows={5}
                                    value={messageText}
                                    onChange={(e) => setMessageText(e.target.value)}
                                    required
                                    placeholder="متن پیام خود را بنویسید یا از قالب‌ها و متغیرها استفاده کنید..."
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm leading-relaxed text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                                />
                                {mode === 'bulk' && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1">متغیرهای پویا:</span>
                                        {QUICK_VARS.map((v) => (
                                            <button
                                                key={v.tag}
                                                type="button"
                                                onClick={() => setMessageText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${v.tag}`)}
                                                className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-700 hover:bg-sky-100 dark:hover:bg-sky-900/40 text-slate-700 dark:text-slate-200 text-[11px] font-bold transition"
                                            >
                                                {v.label} ({v.tag})
                                            </button>
                                        ))}
                                    </div>
                                )}
                                {templates.length > 0 && (
                                    <div className="pt-1 flex flex-wrap items-center gap-1.5">
                                        <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1">قالب سریع:</span>
                                        {templates.slice(0, 6).map((tpl) => (
                                            <button
                                                key={tpl.id}
                                                type="button"
                                                onClick={() => setMessageText(tpl.content)}
                                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-sky-400 text-[11px] text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900"
                                            >
                                                {tpl.title}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={sending}
                            className="w-full flex items-center justify-center gap-2 py-3 px-5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 text-white font-bold text-sm shadow-sm transition"
                        >
                            {sending ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>در حال ارسال...</span>
                                </>
                            ) : (
                                <>
                                    <Send className="w-4 h-4" />
                                    <span>
                                        {mode === 'otp'
                                            ? 'ارسال کد یکبار مصرف (OTP)'
                                            : mode === 'bulk'
                                            ? `ارسال انبوه (${effectiveBulkRecipients.length} گیرنده)`
                                            : 'ارسال پیام'}
                                    </span>
                                </>
                            )}
                        </button>

                        {/* Inline Result Summary */}
                        {sendSummary && (
                            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h4 className="text-xs font-bold text-slate-800 dark:text-white">{sendSummary.title}</h4>
                                    <div className="flex items-center gap-2 text-xs font-bold">
                                        <span className="text-slate-600 dark:text-slate-300">کل: {sendSummary.total}</span>
                                        <span className="text-emerald-600 dark:text-emerald-400">موفق: {sendSummary.sent}</span>
                                        <span className="text-rose-600 dark:text-rose-400">ناموفق: {sendSummary.failed}</span>
                                    </div>
                                </div>
                                {sendSummary.details.length > 0 && (
                                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-700 text-xs">
                                        {sendSummary.details.slice(0, 25).map((d, idx) => (
                                            <div key={idx} className="py-1.5 flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    {d.ok ? (
                                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                                    ) : (
                                                        <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                                    )}
                                                    <span className="font-bold text-slate-700 dark:text-slate-200">{d.channel}</span>
                                                    <span className="font-mono text-slate-500 dark:text-slate-400" dir="ltr">{d.phone}</span>
                                                </div>
                                                {d.error && <span className="text-rose-600 dark:text-rose-400 truncate max-w-[220px]">{d.error}</span>}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </form>

                    {/* Right Column: Recipient Directory or Quick Guide */}
                    <aside className="lg:col-span-5 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 flex flex-col gap-4 shadow-xs">
                        {audience === 'custom' ? (
                            <div className="space-y-4">
                                <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                                    <Bot className="w-4 h-4 text-emerald-600" />
                                    راهنمای سریع ارسال
                                </h3>
                                <ul className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                    <li className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700">
                                        برای انتخاب از مشتریان ثبت‌شده در CRM یا لیست پرسنل، منبع گیرندگان را روی «مشتریان CRM» یا «پرسنل سیستم» قرار دهید.
                                    </li>
                                    <li className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700">
                                        در حالت «کد OTP» می‌توانید کد را به صورت تصادفی بسازید و از طریق بله سفیر (ساختار otp_message) یا پنل پیامکی ارسال کنید.
                                    </li>
                                    <li className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700">
                                        برای ارسال شرطی و خودکار بر اساس وضعیت لید، مدل خودرو، تاخیر پیگیری یا سطح دسترسی پرسنل از تب «قوانین و شرط‌های هوشمند» استفاده کنید.
                                    </li>
                                </ul>
                                {loggedInUser && (
                                    <div className="p-3 rounded-xl bg-sky-50/60 dark:bg-sky-950/20 border border-sky-200/70 dark:border-sky-800 text-xs text-sky-800 dark:text-sky-200">
                                        ارسال‌ها با نام کاربری <span className="font-mono font-bold">{loggedInUser.username}</span> در تاریخچه سرور ثبت می‌شوند.
                                    </div>
                                )}
                            </div>
                        ) : (
                            <>
                                <div className="flex items-center justify-between gap-2">
                                    <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                                        {audience === 'crm_customers' ? (
                                            <Users className="w-4 h-4 text-sky-600" />
                                        ) : (
                                            <UserCheck className="w-4 h-4 text-emerald-600" />
                                        )}
                                        {audience === 'crm_customers' ? 'لیست مشتریان CRM' : 'لیست پرسنل سیستم'}
                                    </h3>
                                    {mode === 'bulk' && dirItems.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={selectAllVisible}
                                            className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline"
                                        >
                                            انتخاب همه ({dirItems.length})
                                        </button>
                                    )}
                                </div>

                                <div className="relative">
                                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="text"
                                        value={dirQuery}
                                        onChange={(e) => setDirQuery(e.target.value)}
                                        placeholder="جستجو بر اساس نام، شماره یا مدل خودرو..."
                                        className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                                    />
                                </div>

                                <div className="flex-1 min-h-[260px] max-h-[440px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700 border border-slate-200 dark:border-slate-700 rounded-xl">
                                    {dirLoading ? (
                                        <div className="p-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                                            <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
                                            <span>در حال دریافت مخاطبین...</span>
                                        </div>
                                    ) : dirItems.length === 0 ? (
                                        <div className="p-8 text-center text-xs text-slate-500">
                                            مخاطبی با شماره موبایل معتبر پیدا نشد.
                                        </div>
                                    ) : (
                                        dirItems.map((item) => {
                                            const checked =
                                                mode === 'bulk'
                                                    ? selectedRecipients.has(String(item.phone))
                                                    : singlePhone === item.phone;
                                            return (
                                                <button
                                                    key={`${item.id}-${item.phone}`}
                                                    type="button"
                                                    onClick={() => toggleRecipient(item)}
                                                    className={`w-full text-right p-3 flex items-center justify-between gap-3 transition ${
                                                        checked
                                                            ? 'bg-sky-50 dark:bg-sky-950/40'
                                                            : 'hover:bg-slate-50 dark:hover:bg-slate-700/40'
                                                    }`}
                                                >
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-bold text-slate-800 dark:text-white truncate">
                                                            {item.name || 'بدون نام'}
                                                        </p>
                                                        <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                                            <span className="font-mono" dir="ltr">{item.phone}</span>
                                                            {item.carModel && <span>• {item.carModel}</span>}
                                                            {item.status && <span>• {item.status}</span>}
                                                            {item.username && <span dir="ltr">• @{item.username}</span>}
                                                        </div>
                                                    </div>
                                                    <div
                                                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                                            checked
                                                                ? 'bg-sky-600 border-sky-600 text-white'
                                                                : 'border-slate-300 dark:border-slate-600'
                                                        }`}
                                                    >
                                                        {checked && <CheckCircle2 className="w-3.5 h-3.5" />}
                                                    </div>
                                                </button>
                                            );
                                        })
                                    )}
                                </div>
                            </>
                        )}
                    </aside>
                </div>
            )}

            {/* RULES TAB */}
            {activeTab === 'RULES' && (
                <RulesBuilderTab
                    rules={rules}
                    config={config}
                    onRefresh={loadRules}
                    onToast={showToast}
                />
            )}

            {/* LOGS TAB */}
            {activeTab === 'LOGS' && (
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-xs">
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                        <h2 className="text-sm font-bold text-slate-800 dark:text-white">تاریخچه ارسال‌ها (سرور)</h2>
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={logChannelFilter}
                                onChange={(e) => setLogChannelFilter(e.target.value)}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-white"
                            >
                                <option value="">همه کانال‌ها</option>
                                <option value="BALE">بله سفیر</option>
                                <option value="BALE_BOT">ربات بله</option>
                                <option value="SMS">پیامک</option>
                            </select>
                            <select
                                value={logKindFilter}
                                onChange={(e) => setLogKindFilter(e.target.value)}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-white"
                            >
                                <option value="">همه نوع‌ها</option>
                                <option value="SINGLE">تکی</option>
                                <option value="BULK">انبوه</option>
                                <option value="OTP">رمز یکبار مصرف</option>
                                <option value="RULE">قانون هوشمند</option>
                            </select>
                            <select
                                value={logStatusFilter}
                                onChange={(e) => setLogStatusFilter(e.target.value)}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-white"
                            >
                                <option value="">همه وضعیت‌ها</option>
                                <option value="SENT">موفق</option>
                                <option value="FAILED">ناموفق</option>
                            </select>
                            <button
                                type="button"
                                onClick={loadLogs}
                                disabled={loadingLogs}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
                                بروزرسانی
                            </button>
                        </div>
                    </div>

                    <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
                        <table className="w-full text-right text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                                <tr>
                                    <th className="p-3 font-bold">زمان</th>
                                    <th className="p-3 font-bold">کانال</th>
                                    <th className="p-3 font-bold">نوع</th>
                                    <th className="p-3 font-bold">گیرنده</th>
                                    <th className="p-3 font-bold">متن / خطا</th>
                                    <th className="p-3 font-bold">فرستنده</th>
                                    <th className="p-3 font-bold">وضعیت</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                {loadingLogs ? (
                                    <tr>
                                        <td colSpan={7} className="p-8 text-center text-slate-500">
                                            <Loader2 className="w-5 h-5 animate-spin inline-block ml-2 text-sky-500" />
                                            در حال بارگذاری...
                                        </td>
                                    </tr>
                                ) : logs.length === 0 ? (
                                    <tr>
                                        <td colSpan={7} className="p-8 text-center text-slate-500">
                                            هنوز رکورد ارسالی ثبت نشده است.
                                        </td>
                                    </tr>
                                ) : (
                                    logs.map((row) => (
                                        <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-700/30">
                                            <td className="p-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                                                {formatDateTime(row.sentAt)}
                                            </td>
                                            <td className="p-3 whitespace-nowrap">{channelBadge(row.type)}</td>
                                            <td className="p-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                                                {kindLabel(row.kind)}
                                            </td>
                                            <td className="p-3 whitespace-nowrap">
                                                <div className="font-bold text-slate-800 dark:text-white">{row.recipientName || '—'}</div>
                                                <div className="font-mono text-[11px] text-slate-500" dir="ltr">{row.recipientNumber}</div>
                                            </td>
                                            <td className="p-3 max-w-xs">
                                                <p className="truncate text-slate-700 dark:text-slate-300" title={row.message}>
                                                    {row.message}
                                                </p>
                                                {row.errorMessage && (
                                                    <p className="text-[11px] text-rose-600 dark:text-rose-400 truncate mt-0.5" title={row.errorMessage}>
                                                        {row.errorMessage}
                                                    </p>
                                                )}
                                            </td>
                                            <td className="p-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                                                {row.sender || '—'}
                                            </td>
                                            <td className="p-3 whitespace-nowrap">
                                                {row.status === 'SENT' ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 font-bold">
                                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                                        موفق
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 font-bold">
                                                        <XCircle className="w-3.5 h-3.5" />
                                                        ناموفق
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* TEMPLATES TAB */}
            {activeTab === 'TEMPLATES' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <form
                        onSubmit={handleSaveTemplate}
                        className="lg:col-span-5 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-xs h-fit"
                    >
                        <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                            <Plus className="w-4 h-4 text-sky-600" />
                            افزودن قالب جدید
                        </h2>
                        <div>
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">عنوان قالب</label>
                            <input
                                type="text"
                                value={tplTitle}
                                onChange={(e) => setTplTitle(e.target.value)}
                                placeholder="مثال: پیگیری لید جدید"
                                required
                                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">دسته‌بندی</label>
                                <input
                                    type="text"
                                    value={tplCategory}
                                    onChange={(e) => setTplCategory(e.target.value)}
                                    placeholder="فروش / پیگیری / پرسنل"
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">کانال پیشنهادی</label>
                                <select
                                    value={tplChannel}
                                    onChange={(e) => setTplChannel(e.target.value as 'ALL' | 'BALE' | 'SMS')}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                                >
                                    <option value="ALL">همه کانال‌ها</option>
                                    <option value="BALE">پیام‌رسان بله</option>
                                    <option value="SMS">پنل پیامکی</option>
                                </select>
                            </div>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">متن قالب</label>
                            <textarea
                                rows={5}
                                value={tplContent}
                                onChange={(e) => setTplContent(e.target.value)}
                                required
                                placeholder="سلام {fullName} عزیز، درباره خودروی {carModel} در خدمت شما هستیم..."
                                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                            />
                            <div className="flex flex-wrap gap-1.5 mt-2">
                                {QUICK_VARS.map((v) => (
                                    <button
                                        key={v.tag}
                                        type="button"
                                        onClick={() => setTplContent((p) => `${p}${p && !p.endsWith(' ') ? ' ' : ''}${v.tag}`)}
                                        className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-sky-100 dark:hover:bg-sky-900/40"
                                    >
                                        {v.tag}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <button
                            type="submit"
                            disabled={savingTpl}
                            className="w-full py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 text-white text-xs font-bold flex items-center justify-center gap-2"
                        >
                            {savingTpl ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                            ذخیره قالب
                        </button>
                    </form>

                    <div className="lg:col-span-7 space-y-3">
                        {templates.length === 0 ? (
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-10 text-center text-xs text-slate-500">
                                هنوز قالبی ثبت نشده است. از فرم کنار صفحه اولین قالب را ایجاد کنید.
                            </div>
                        ) : (
                            templates.map((tpl) => (
                                <div
                                    key={tpl.id}
                                    className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-2.5 shadow-xs"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <h3 className="text-sm font-bold text-slate-800 dark:text-white">{tpl.title}</h3>
                                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-[11px] text-slate-600 dark:text-slate-300 font-bold">
                                                {tpl.category}
                                            </span>
                                            <span className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-900/30 text-[11px] text-sky-700 dark:text-sky-300 font-bold">
                                                {tpl.channel === 'BALE' ? 'بله' : tpl.channel === 'SMS' ? 'پیامک' : 'همه'}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => applyTemplate(tpl.content)}
                                                className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                                            >
                                                استفاده در ارسال
                                            </button>
                                            {confirmDeleteTplId === tpl.id ? (
                                                <div className="flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteTemplate(tpl.id)}
                                                        className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold"
                                                    >
                                                        تأیید حذف
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setConfirmDeleteTplId(null)}
                                                        className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold"
                                                    >
                                                        انصراف
                                                    </button>
                                                </div>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => setConfirmDeleteTplId(tpl.id)}
                                                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                                    aria-label="حذف قالب"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed bg-slate-50 dark:bg-slate-900/60 p-3 rounded-xl">
                                        {tpl.content}
                                    </p>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}

            {/* PWA BROWSER NOTIFICATIONS TAB */}
            {activeTab === 'PWA_NOTIFICATIONS' && (
                <div className="space-y-4">
                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-xs">
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                            <div>
                                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                    مرکز اعلان‌های پاپ‌آپ PWA و بستر اینترانت
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                    دریافت آنی پیام‌های بله، پیامک و هشدارهای سیستم به صورت دسکتاپ/مرورگر بدون نیاز به سرویس‌های ابری خارجی (مانند Firebase).
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => void loadPwaInbox()}
                                    disabled={loadingPwa}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200"
                                >
                                    <RefreshCw className={`w-3.5 h-3.5 ${loadingPwa ? 'animate-spin' : ''}`} />
                                    <span>بروزرسانی</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void handleMarkPwaRead(undefined, true)}
                                    className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-xs font-bold text-slate-700 dark:text-slate-200"
                                >
                                    علامت‌گذاری همه به عنوان خوانده‌شده
                                </button>
                            </div>
                        </div>

                        {/* Permission Banner */}
                        <div className="p-4 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                            <div className="text-xs space-y-1">
                                <div className="font-bold text-sky-900 dark:text-sky-200">
                                    وضعیت دسترسی مرورگر: {browserPerm === 'granted' ? 'فعال و مجاز ✅' : browserPerm === 'denied' ? 'مسدود شده ❌' : 'در انتظار تایید ⚠️'}
                                </div>
                                <div className="text-sky-700 dark:text-sky-300">
                                    {browserPerm === 'granted'
                                        ? 'مرورگر شما اجازه نمایش نوتیفیکیشن‌های پاپ‌آپ را صادر کرده است.'
                                        : 'برای دریافت هشدارها حتی زمانی که برنامه در پس‌زمینه است، دسترسی اعلان‌ها را فعال کنید.'}
                                </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                {browserPerm !== 'granted' && (
                                    <button
                                        type="button"
                                        onClick={() => void handleEnableBrowserPerm()}
                                        className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs"
                                    >
                                        فعال‌سازی اعلان‌های مرورگر
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => showDesktopNotification('تست اعلان پاپ‌آپ AutoLead', 'این یک پیام آزمایشی از مرکز اعلان‌های اینترانت است.')}
                                    className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 text-xs font-bold"
                                >
                                    ارسال تست پاپ‌آپ
                                </button>
                            </div>
                        </div>

                        {/* Filter Bar */}
                        <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-700">
                            {['ALL', 'UNREAD', 'BALE', 'SMS', 'SYSTEM'].map((fKey) => (
                                <button
                                    key={fKey}
                                    type="button"
                                    onClick={() => setPwaFilter(fKey)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                                        pwaFilter === fKey
                                            ? 'bg-sky-600 text-white'
                                            : 'bg-slate-100 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                                    }`}
                                >
                                    {fKey === 'ALL' && 'همه'}
                                    {fKey === 'UNREAD' && 'فقط خوانده‌نشده'}
                                    {fKey === 'BALE' && 'بله'}
                                    {fKey === 'SMS' && 'پیامک'}
                                    {fKey === 'SYSTEM' && 'سیستم'}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Inbox List */}
                    <div className="space-y-2.5">
                        {pwaInbox
                            .filter((item) => {
                                if (pwaFilter === 'UNREAD') return !item.isRead;
                                if (pwaFilter === 'BALE') return item.channel === 'BALE';
                                if (pwaFilter === 'SMS') return item.channel === 'SMS';
                                if (pwaFilter === 'SYSTEM') return item.channel === 'SYSTEM';
                                return true;
                            })
                            .map((item) => (
                                <div
                                    key={item.id}
                                    className={`bg-white dark:bg-slate-800 rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                                        item.isRead
                                            ? 'border-slate-200 dark:border-slate-700 opacity-85'
                                            : 'border-sky-300 dark:border-sky-700 bg-sky-50/40 dark:bg-sky-950/20 shadow-xs'
                                    }`}
                                >
                                    <div className="space-y-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <span
                                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                                    item.channel === 'BALE'
                                                        ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300'
                                                        : item.channel === 'SMS'
                                                        ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300'
                                                        : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                                                }`}
                                            >
                                                {item.channel}
                                            </span>
                                            <h3 className="text-sm font-bold text-slate-900 dark:text-white">{item.title}</h3>
                                            {!item.isRead && (
                                                <span className="w-2 h-2 rounded-full bg-sky-600 shrink-0" title="خوانده نشده" />
                                            )}
                                        </div>
                                        <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                                            {item.body}
                                        </p>
                                        <div className="text-[11px] text-slate-400">{formatDateTime(item.createdAt)}</div>
                                    </div>
                                    {!item.isRead && (
                                        <button
                                            type="button"
                                            onClick={() => void handleMarkPwaRead(item.id)}
                                            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 shrink-0 self-start sm:self-auto"
                                        >
                                            علامت‌گذاری به‌عنوان خوانده‌شده
                                        </button>
                                    )}
                                </div>
                            ))}
                        {pwaInbox.length === 0 && (
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-12 text-center text-xs text-slate-400">
                                هیچ اعلانی در صندوق پستی شما وجود ندارد.
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* SYSTEM ALERTS TAB */}
            {activeTab === 'SYSTEM_ALERTS' && isAdmin && (
                <SystemAlertsTab onToast={showToast} />
            )}

            {/* UNIFIED INBOX TAB */}
            {activeTab === 'INBOX' && (
                <UnifiedInboxTab showToast={showToast} />
            )}

            {/* CHANNELS & BROADCAST TAB */}
            {activeTab === 'CHANNELS' && (
                <ChannelsBroadcastTab showToast={showToast} />
            )}

            {/* PER-USER WHATSAPP TAB */}
            {activeTab === 'WHATSAPP' && (
                <WhatsAppConnectTab showToast={showToast} />
            )}

            {/* BOT & AI AUTOMATION TAB */}
            {activeTab === 'AUTOMATION' && (
                <BotAutomationTab isAdmin={isAdmin} showToast={showToast} />
            )}

            {/* SITE CHATBOX TAB */}
            {activeTab === 'CHATBOX' && (
                <SiteChatboxTab isAdmin={isAdmin} showToast={showToast} />
            )}

            {/* SETTINGS TAB */}
            {activeTab === 'SETTINGS' && (
                <MessagingSettingsTab
                    config={config}
                    isAdmin={isAdmin}
                    onSaved={(next) => {
                        setConfig(next);
                    }}
                    onToast={showToast}
                />
            )}
        </div>
    );
};

export default NotificationCenterPage;

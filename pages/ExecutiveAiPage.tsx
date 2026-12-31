import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Sparkles,
    Send,
    ShieldCheck,
    Zap,
    Trash2,
    Wrench,
    X,
    Search,
    CheckCircle2,
    AlertCircle,
    Ban,
    Copy,
    Check,
    Clock,
    ChevronDown,
    ChevronUp,
    BarChart3,
    Users,
    Shuffle,
    PhoneCall,
    Car,
    MessageSquare,
    CalendarCheck2,
    TrendingUp,
    Loader2,
    Route,
} from 'lucide-react';
import MarkdownRenderer from '../components/MarkdownRenderer';
import AiProviderRoutingDrawer from '../components/AiProviderRoutingDrawer';
import {
    getExecutiveAiStatus,
    getExecutiveAiTools,
    sendExecutiveAiChat,
    type ExecutiveAiStatus,
    type ExecutiveAiToolExecution,
    type ExecutiveAiToolInfo,
} from '../services/executiveAiClient';
import type { MyProfile } from '../types';

interface ExecutiveAiPageProps {
    loggedInUser?: MyProfile | null;
}

interface ChatMessage {
    id: string;
    role: 'user' | 'assistant';
    text: string;
    createdAt: string;
    toolsUsed?: ExecutiveAiToolExecution[];
    elapsedMs?: number;
    readOnly?: boolean;
    isError?: boolean;
}

const SCOPE_LABELS: Record<string, string> = {
    'inventory:read': 'موجودی و بخشنامه',
    'inventory:write': 'ویرایش موجودی',
    'prices:read': 'قیمت روز',
    'catalog:read': 'کاتالوگ خودرو',
    'crm:read': 'مشتریان و CRM',
    'crm:write': 'ثبت در CRM',
    'orders:read': 'سفارشات فروش',
    'orders:write': 'مدیریت سفارشات',
    'deliveries:read': 'ورود و خروج خودرو',
    'contracts:read': 'قرارداد و لیزینگ',
    'hr:read': 'منابع انسانی',
    'hr:write': 'تغییرات منابع انسانی',
    'counter:read': 'نوبت‌دهی کانتر',
    'counter:write': 'قرعه‌کشی کانتر',
    'wordpress:read': 'وردپرس و وبلاگ',
    'wordpress:write': 'مدیریت وردپرس',
    'omnichannel:read': 'پیام‌رسان یکپارچه',
    'omnichannel:write': 'ارسال پیام',
    'operations:read': 'انبار و عملیات',
    'operations:write': 'ثبت عملیات انبار',
    'marketing:read': 'تبلیغات و سئو',
    'messaging:send': 'ارسال بله و پیامک',
    'analytics:read': 'آمار و عملکرد پرسنل',
    'market:read': 'بازار دیوار',
    'admin:read': 'مدیریت سیستم',
    'admin:write': 'تنظیمات مدیریتی',
    'commission:read': 'کمیسیون و سودآوری',
};

const QUICK_PROMPTS = [
    {
        title: 'گزارش مدیریتی امروز',
        subtitle: 'موجودی، سفارشات، قیمت و تماس‌ها',
        prompt: 'یک گزارش خلاصه مدیریتی از وضعیت امروز سازمان شامل تعداد موجودی، سفارشات فروش، تماس‌های پاسخ‌داده‌شده و بی‌پاسخ ارائه بده.',
        icon: BarChart3,
        requiresWrite: false,
    },
    {
        title: 'سودآورترین و کم‌سودترین پرسنل',
        subtitle: 'تحلیل عملکرد ۳۶۰ درجه و فروش',
        prompt: 'عملکرد ۳۶۰ درجه پرسنل را بررسی کن و در قالب جدول نشان بده چه کسانی بیشترین و کمترین فروش و سودآوری، بیشترین مکالمه و بیشترین گزارش CRM را داشته‌اند.',
        icon: TrendingUp,
        requiresWrite: false,
    },
    {
        title: 'جایگاه امروز کانتر حضوری',
        subtitle: 'لیست پرسنل و شاخص عدالت چرخش',
        prompt: 'برنامه نوبت‌دهی کانتر حضوری امروز را همراه با محل قرارگیری هر نفر (ورودی، برند وال، اتاق مدیر فروش و بالا) و شاخص عدالت چرخش نمایش بده.',
        icon: Shuffle,
        requiresWrite: false,
    },
    {
        title: 'اجرای قرعه‌کشی جدید کانتر',
        subtitle: 'قرعه‌کشی چرخشی عادلانه هفته پیش رو',
        prompt: 'با توجه به تنظیمات فعلی محل‌ها، یک قرعه‌کشی جدید و عادلانه برای نوبت‌دهی کانتر حضوری در ۷ روز آینده اجرا کن و جدول نتیجه را نشان بده.',
        icon: Users,
        requiresWrite: true,
    },
    {
        title: 'وضعیت تماس‌ها و گزارش CRM',
        subtitle: 'تماس‌های بی‌پاسخ و پوشش اپراتورها',
        prompt: 'خلاصه وضعیت تماس‌های VoIP را بررسی کن و بگو چند درصد تماس‌ها پاسخ داده شده و وضعیت ثبت گزارش پیگیری پرسنل در CRM چطور است.',
        icon: PhoneCall,
        requiresWrite: false,
    },
    {
        title: 'موجودی و قیمت روز خودروها',
        subtitle: 'فهرست خودروهای آماده فروش',
        prompt: 'آخرین موجودی آماده فروش و قیمت روز خودروهای پرطرفدار را در یک جدول مرتب ارائه بده.',
        icon: Car,
        requiresWrite: false,
    },
    {
        title: 'خلاصه پیام‌رسان یکپارچه',
        subtitle: 'تلگرام، بله، واتساپ و چت سایت',
        prompt: 'آخرین پیام‌ها و وضعیت کانال‌های متصل در پیام‌رسان یکپارچه (تلگرام، بله، واتساپ و چت سایت) را بررسی و خلاصه کن.',
        icon: MessageSquare,
        requiresWrite: false,
    },
    {
        title: 'درخواست‌های اداری منتظر تایید',
        subtitle: 'مرخصی، اضافه‌کار و مساعده',
        prompt: 'لیست درخواست‌های مرخصی، اضافه‌کار و مساعده‌ای که هنوز تعیین وضعیت نشده‌اند را نمایش بده.',
        icon: CalendarCheck2,
        requiresWrite: false,
    },
];

const formatTime = (iso: string): string => {
    try {
        return new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
    } catch {
        return '';
    }
};

const ExecutiveAiPage: React.FC<ExecutiveAiPageProps> = ({ loggedInUser }) => {
    const storageKey = useMemo(
        () => `autolead_executive_ai_history_${loggedInUser?.username || 'gm'}`,
        [loggedInUser?.username]
    );

    const [messages, setMessages] = useState<ChatMessage[]>(() => {
        try {
            const raw = localStorage.getItem(storageKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) return parsed;
            }
        } catch {
            // ignore corrupted storage
        }
        return [];
    });
    const [input, setInput] = useState('');
    const [readOnly, setReadOnly] = useState(false);
    const [isSending, setIsSending] = useState(false);
    const [status, setStatus] = useState<ExecutiveAiStatus | null>(null);
    const [statusError, setStatusError] = useState<string | null>(null);
    const [isToolsOpen, setIsToolsOpen] = useState(false);
    const [isRoutingOpen, setIsRoutingOpen] = useState(false);
    const [toolsList, setToolsList] = useState<ExecutiveAiToolInfo[]>([]);
    const [toolsLoading, setToolsLoading] = useState(false);
    const [toolsSearch, setToolsSearch] = useState('');
    const [toolsFilter, setToolsFilter] = useState<'all' | 'read' | 'write'>('all');
    const [expandedToolsMsgId, setExpandedToolsMsgId] = useState<string | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);

    const bottomRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLTextAreaElement | null>(null);

    useEffect(() => {
        try {
            localStorage.setItem(storageKey, JSON.stringify(messages.slice(-40)));
        } catch {
            // ignore quota errors
        }
    }, [messages, storageKey]);

    const refreshStatus = () => {
        getExecutiveAiStatus()
            .then((s) => {
                setStatus(s);
                setStatusError(null);
            })
            .catch((err) => {
                setStatusError(err?.message || 'خطا در بررسی وضعیت دستیار');
            });
    };

    useEffect(() => {
        refreshStatus();
    }, []);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, isSending]);

    const openToolsDrawer = async () => {
        setIsToolsOpen(true);
        if (toolsList.length > 0 || toolsLoading) return;
        setToolsLoading(true);
        try {
            const res = await getExecutiveAiTools();
            setToolsList(res.tools || []);
        } catch {
            // keep empty state
        } finally {
            setToolsLoading(false);
        }
    };

    const groupedTools = useMemo(() => {
        const q = toolsSearch.trim().toLowerCase();
        const filtered = toolsList.filter((t) => {
            if (toolsFilter === 'read' && t.isWrite) return false;
            if (toolsFilter === 'write' && !t.isWrite) return false;
            if (!q) return true;
            return (
                t.name.toLowerCase().includes(q) ||
                t.title.toLowerCase().includes(q) ||
                t.description.toLowerCase().includes(q) ||
                (SCOPE_LABELS[t.scope] || t.scope).toLowerCase().includes(q)
            );
        });
        const map = new Map<string, ExecutiveAiToolInfo[]>();
        for (const t of filtered) {
            const arr = map.get(t.scope) || [];
            arr.push(t);
            map.set(t.scope, arr);
        }
        return Array.from(map.entries());
    }, [toolsList, toolsSearch, toolsFilter]);

    const handleSend = async (customText?: string, forceAllowWrite?: boolean) => {
        const text = String(customText ?? input).trim();
        if (!text || isSending) return;

        const effectiveReadOnly = forceAllowWrite ? false : readOnly;
        if (forceAllowWrite && readOnly) {
            setReadOnly(false);
        }

        const userMsg: ChatMessage = {
            id: `u-${Date.now()}`,
            role: 'user',
            text,
            createdAt: new Date().toISOString(),
        };

        const historyPayload = messages
            .filter((m) => !m.isError)
            .slice(-10)
            .map((m) => ({ role: m.role, text: m.text }));

        setMessages((prev) => [...prev, userMsg]);
        if (!customText) setInput('');
        setIsSending(true);

        try {
            const resp = await sendExecutiveAiChat({
                message: text,
                history: historyPayload,
                readOnly: effectiveReadOnly,
            });
            const assistantMsg: ChatMessage = {
                id: `a-${Date.now()}`,
                role: 'assistant',
                text: resp.reply,
                createdAt: new Date().toISOString(),
                toolsUsed: resp.toolsUsed || [],
                elapsedMs: resp.elapsedMs,
                readOnly: resp.readOnly,
            };
            setMessages((prev) => [...prev, assistantMsg]);
            if (resp.toolsUsed?.length) {
                setExpandedToolsMsgId(assistantMsg.id);
            }
        } catch (err: any) {
            setMessages((prev) => [
                ...prev,
                {
                    id: `e-${Date.now()}`,
                    role: 'assistant',
                    text: err?.message || 'در پردازش درخواست خطایی رخ داد.',
                    createdAt: new Date().toISOString(),
                    isError: true,
                },
            ]);
        } finally {
            setIsSending(false);
            setTimeout(() => inputRef.current?.focus(), 60);
        }
    };

    const handleClearChat = () => {
        setMessages([]);
        setExpandedToolsMsgId(null);
        try {
            localStorage.removeItem(storageKey);
        } catch {
            // ignore
        }
    };

    const handleCopy = (id: string, text: string) => {
        navigator.clipboard?.writeText(text).catch(() => {});
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 1800);
    };

    return (
        <div className="flex flex-col h-[calc(100dvh-9rem)] lg:h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
            {/* Compact Executive Header */}
            <header className="shrink-0 px-3 sm:px-6 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-sky-600 text-white flex items-center justify-center shrink-0">
                        <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                        <h1 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                            دستیار هوشمند مدیر ارشد
                        </h1>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {status
                                ? `متصل به ${status.totalTools} ابزار واقعی سازمان (${status.readTools} گزارش · ${status.writeTools} اجرایی)`
                                : 'مرکز فرماندهی و گزارش‌گیری لحظه‌ای سازمان'}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                    {/* Execution Mode Toggle */}
                    <div className="flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]">
                        <button
                            type="button"
                            onClick={() => setReadOnly(true)}
                            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold transition-colors ${
                                readOnly
                                    ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                            }`}
                            title="فقط خواندن داده‌ها و ارائه گزارش بدون تغییر اطلاعات"
                        >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>فقط گزارش</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setReadOnly(false)}
                            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold transition-colors ${
                                !readOnly
                                    ? 'bg-slate-900 dark:bg-sky-600 text-white shadow-xs'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                            }`}
                            title="اجازه اجرای دستورات واقعی مثل قرعه‌کشی کانتر، ثبت در CRM و تایید درخواست‌ها"
                        >
                            <Zap className="w-3.5 h-3.5" />
                            <span>اجرای کامل</span>
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => setIsRoutingOpen(true)}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors max-w-[190px]"
                        title="تنظیم Custom URL، Route و مدل هوش مصنوعی"
                    >
                        <Route className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="truncate font-mono text-[11px]">
                            {status
                                ? status.providerMode === 'custom'
                                    ? status.model
                                    : 'Gemini'
                                : 'مسیریابی AI'}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={openToolsDrawer}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors"
                    >
                        <Wrench className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                        <span className="hidden sm:inline">ابزارهای متصل</span>
                        {status && (
                            <span className="text-[10px] font-black text-sky-600 dark:text-sky-400 tabular-nums">
                                {status.totalTools}
                            </span>
                        )}
                    </button>

                    {messages.length > 0 && (
                        <button
                            type="button"
                            onClick={handleClearChat}
                            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                            title="شروع گفت‌وگوی جدید"
                        >
                            <Trash2 className="w-4 h-4" />
                        </button>
                    )}
                </div>
            </header>

            {/* Server Configuration Warning */}
            {(status && !status.configured) || statusError ? (
                <div className="shrink-0 mx-3 sm:mx-6 mt-3 px-4 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="leading-relaxed">
                            {statusError ||
                                'کلید سرویس پیش‌فرض (GEMINI_API_KEY) تنظیم نشده است. می‌توانید آن را در Secrets سرور ثبت کنید یا یک Custom URL / Route (مثل Liara AI) فعال کنید.'}
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setIsRoutingOpen(true)}
                        className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition-colors"
                    >
                        تنظیم Custom URL / Route
                    </button>
                </div>
            ) : null}

            {/* Scrollable Chat Stream */}
            <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-4">
                {messages.length === 0 ? (
                    <div className="max-w-4xl mx-auto pt-4 sm:pt-8 space-y-6">
                        <div className="text-center space-y-2">
                            <h2 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                                همه اطلاعات سازمان در یک گفت‌وگو
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-xl mx-auto leading-relaxed">
                                گزارش لحظه‌ای بگیرید یا دستور اجرایی بدهید؛ از سودآوری پرسنل و قرعه‌کشی کانتر حضوری تا موجودی، قیمت، CRM و پیام‌رسان یکپارچه.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                            {QUICK_PROMPTS.map((item) => {
                                const Icon = item.icon;
                                return (
                                    <button
                                        key={item.title}
                                        type="button"
                                        onClick={() => handleSend(item.prompt, item.requiresWrite)}
                                        disabled={isSending}
                                        className="group text-right p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-400 dark:hover:border-sky-500 transition-all shadow-xs hover:shadow-sm disabled:opacity-60 flex flex-col gap-2"
                                    >
                                        <div className="flex items-center justify-between w-full">
                                            <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 group-hover:bg-sky-50 dark:group-hover:bg-sky-900/40 text-slate-600 dark:text-slate-300 group-hover:text-sky-600 dark:group-hover:text-sky-400 flex items-center justify-center transition-colors">
                                                <Icon className="w-4 h-4" />
                                            </div>
                                            {item.requiresWrite && (
                                                <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                                    اجرایی
                                                </span>
                                            )}
                                        </div>
                                        <div>
                                            <div className="text-xs font-black text-slate-800 dark:text-slate-100 mb-0.5">
                                                {item.title}
                                            </div>
                                            <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                                {item.subtitle}
                                            </div>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ) : (
                    <div className="max-w-4xl mx-auto space-y-4">
                        {messages.map((msg) => {
                            const isUser = msg.role === 'user';
                            const isToolsExpanded = expandedToolsMsgId === msg.id;
                            const toolCount = msg.toolsUsed?.length || 0;

                            return (
                                <div
                                    key={msg.id}
                                    className={`flex flex-col ${isUser ? 'items-start' : 'items-end'}`}
                                >
                                    <div
                                        className={`max-w-[94%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-xs sm:text-sm ${
                                            isUser
                                                ? 'bg-slate-900 dark:bg-sky-600 text-white rounded-tr-sm'
                                                : msg.isError
                                                ? 'bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-200 rounded-tl-sm'
                                                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 shadow-xs rounded-tl-sm'
                                        }`}
                                    >
                                        {isUser ? (
                                            <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                                        ) : (
                                            <MarkdownRenderer content={msg.text} />
                                        )}

                                        {/* Transparent Executed Tools Accordion */}
                                        {!isUser && toolCount > 0 && (
                                            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setExpandedToolsMsgId(isToolsExpanded ? null : msg.id)
                                                    }
                                                    className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
                                                >
                                                    <Wrench className="w-3.5 h-3.5" />
                                                    <span>{toolCount} ابزار سازمانی بررسی/اجرا شد</span>
                                                    {isToolsExpanded ? (
                                                        <ChevronUp className="w-3.5 h-3.5" />
                                                    ) : (
                                                        <ChevronDown className="w-3.5 h-3.5" />
                                                    )}
                                                </button>

                                                {isToolsExpanded && (
                                                    <div className="mt-2 space-y-1.5">
                                                        {msg.toolsUsed!.map((t, idx) => (
                                                            <div
                                                                key={`${t.name}-${idx}`}
                                                                className="flex items-start justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700/60 text-[11px]"
                                                            >
                                                                <div className="flex items-start gap-1.5 min-w-0">
                                                                    {t.status === 'OK' ? (
                                                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                                                                    ) : t.status === 'DENIED' ? (
                                                                        <Ban className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                                                                    ) : (
                                                                        <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
                                                                    )}
                                                                    <div className="min-w-0">
                                                                        <div className="font-bold text-slate-700 dark:text-slate-200 truncate">
                                                                            {t.title}
                                                                            <span className="font-normal text-slate-400 mr-1.5">
                                                                                ({SCOPE_LABELS[t.scope] || t.scope})
                                                                            </span>
                                                                        </div>
                                                                        <div className="text-slate-500 dark:text-slate-400 truncate">
                                                                            {t.summary}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                                <span className="text-[10px] font-mono text-slate-400 shrink-0 tabular-nums">
                                                                    {t.durationMs}ms
                                                                </span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {/* Message Meta */}
                                    <div className="flex items-center gap-2.5 mt-1 px-1 text-[10px] text-slate-400">
                                        <span>{formatTime(msg.createdAt)}</span>
                                        {typeof msg.elapsedMs === 'number' && (
                                            <span className="inline-flex items-center gap-0.5 tabular-nums">
                                                <Clock className="w-3 h-3" />
                                                {(msg.elapsedMs / 1000).toFixed(1)}ث
                                            </span>
                                        )}
                                        {!isUser && !msg.isError && (
                                            <button
                                                type="button"
                                                onClick={() => handleCopy(msg.id, msg.text)}
                                                className="inline-flex items-center gap-1 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                                            >
                                                {copiedId === msg.id ? (
                                                    <>
                                                        <Check className="w-3 h-3 text-emerald-500" />
                                                        <span>کپی شد</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <Copy className="w-3 h-3" />
                                                        <span>کپی</span>
                                                    </>
                                                )}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}

                        {isSending && (
                            <div className="flex items-end flex-col">
                                <div className="px-4 py-3 rounded-2xl rounded-tl-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 shadow-xs">
                                    <Loader2 className="w-4 h-4 animate-spin text-sky-600 dark:text-sky-400" />
                                    <span>در حال بررسی داده‌های واقعی سازمان و آماده‌سازی پاسخ...</span>
                                </div>
                            </div>
                        )}
                        <div ref={bottomRef} />
                    </div>
                )}
            </div>

            {/* Pinned Composer */}
            <div className="shrink-0 px-3 sm:px-6 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        handleSend();
                    }}
                    className="max-w-4xl mx-auto flex items-end gap-2"
                >
                    <textarea
                        ref={inputRef}
                        rows={1}
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                handleSend();
                            }
                        }}
                        placeholder={
                            readOnly
                                ? 'سوال یا گزارش مورد نظر را بنویسید (حالت فقط گزارش‌گیری فعال است)...'
                                : 'سوال بپرسید یا دستور اجرایی بدهید (مثال: امروز چه کسانی در کانتر ورودی هستند؟)'
                        }
                        className="flex-1 resize-none max-h-36 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 focus:outline-none text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 leading-relaxed"
                    />
                    <button
                        type="submit"
                        disabled={!input.trim() || isSending}
                        className="shrink-0 h-10 w-10 sm:w-auto sm:px-4 rounded-2xl bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-700 disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                        <Send className="w-4 h-4 -rotate-180" />
                        <span className="hidden sm:inline">ارسال</span>
                    </button>
                </form>
            </div>

            {/* Slide-Over Connected Tools Drawer */}
            {isToolsOpen && (
                <div
                    className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex justify-start"
                    onClick={() => setIsToolsOpen(false)}
                >
                    <div
                        className="w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                    ابزارهای متصل به دستیار
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {toolsList.length || status?.totalTools || 0} ابزار فعال از سرور MCP
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsToolsOpen(false)}
                                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
                            <div className="relative">
                                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={toolsSearch}
                                    onChange={(e) => setToolsSearch(e.target.value)}
                                    placeholder="جستجو در نام یا توضیح ابزار..."
                                    className="w-full pr-9 pl-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:border-sky-500"
                                />
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px]">
                                {[
                                    { id: 'all', label: 'همه' },
                                    { id: 'read', label: 'گزارش‌گیری' },
                                    { id: 'write', label: 'اجرایی' },
                                ].map((tab) => (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setToolsFilter(tab.id as any)}
                                        className={`px-3 py-1 rounded-lg font-bold transition-colors ${
                                            toolsFilter === tab.id
                                                ? 'bg-slate-900 dark:bg-sky-600 text-white'
                                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        {tab.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto p-3 space-y-4">
                            {toolsLoading ? (
                                <div className="flex items-center justify-center py-12 text-xs text-slate-500 gap-2">
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>در حال بارگذاری ابزارها...</span>
                                </div>
                            ) : groupedTools.length === 0 ? (
                                <div className="text-center py-12 text-xs text-slate-400">
                                    ابزاری با این فیلتر یافت نشد.
                                </div>
                            ) : (
                                groupedTools.map(([scope, items]) => (
                                    <div key={scope} className="space-y-1.5">
                                        <div className="text-[11px] font-black text-slate-500 dark:text-slate-400 px-1 flex items-center justify-between">
                                            <span>{SCOPE_LABELS[scope] || scope}</span>
                                            <span className="tabular-nums">{items.length}</span>
                                        </div>
                                        {items.map((tool) => (
                                            <div
                                                key={tool.name}
                                                className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800 text-xs"
                                            >
                                                <div className="flex items-center justify-between gap-2 mb-0.5">
                                                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                                        {tool.title}
                                                    </span>
                                                    <span
                                                        className={`text-[10px] font-bold shrink-0 ${
                                                            tool.isWrite
                                                                ? 'text-amber-600 dark:text-amber-400'
                                                                : 'text-emerald-600 dark:text-emerald-400'
                                                        }`}
                                                    >
                                                        {tool.isWrite ? 'اجرایی' : 'گزارش'}
                                                    </span>
                                                </div>
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                                    {tool.description}
                                                </p>
                                            </div>
                                        ))}
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Custom AI Provider URL & Route Configuration Drawer */}
            <AiProviderRoutingDrawer
                isOpen={isRoutingOpen}
                onClose={() => setIsRoutingOpen(false)}
                onStateChanged={() => refreshStatus()}
            />
        </div>
    );
};

export default ExecutiveAiPage;

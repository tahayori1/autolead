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
    Brain,
    CheckCheck,
    HelpCircle,
    Plus,
    BookOpen,
    Edit3,
} from 'lucide-react';
import MarkdownRenderer from '../components/MarkdownRenderer';
import AiProviderRoutingDrawer from '../components/AiProviderRoutingDrawer';
import {
    deleteExecutiveMemoryItem,
    deleteExecutiveSkillItem,
    getExecutiveAiStatus,
    getExecutiveAiTools,
    getExecutiveMemories,
    getExecutiveSkills,
    saveExecutiveMemoryItem,
    saveExecutiveSkillItem,
    sendExecutiveAiChat,
    type ExecutiveAiStatus,
    type ExecutiveAiToolExecution,
    type ExecutiveAiToolInfo,
    type ExecutiveMemoryItem,
    type ExecutiveSkillItem,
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
    requiresApproval?: {
        toolName: string;
        title: string;
        args: Record<string, any>;
    } | null;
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

const AGENT_QUICK_PROMPTS = [
    {
        title: 'قیمت بازار و موجودی KMK T9 کارکرده',
        subtitle: 'جستجو در موجودی، باما و دیوار',
        prompt: 'قیمت خودرو KMC T9 کارکرده را در لیست موجودی‌ها، قیمت روز و در صورت نیاز با جستجو در دیوار و باما بررسی کن و بازه قیمت پیشنهادی را گزارش بده.',
        icon: Car,
        requiresWrite: false,
    },
    {
        title: 'پورسانت و عملکرد ماه قبل پرسنل',
        subtitle: 'تحلیل کمیسیون، فروش و فعالیت‌ها',
        prompt: 'پورسانت و عملکرد پرسنل را برای ماه قبل بررسی کن و مشخص کن کدام پرسنل بیشترین سودآوری و فروش را داشته‌اند.',
        icon: TrendingUp,
        requiresWrite: false,
    },
    {
        title: 'بررسی تماس‌های بی‌خاتمه و CRM',
        subtitle: 'گزارش پوشش و پیگیری مشتریان',
        prompt: 'تماس‌های VoIP و میزان ثبت گزارش پیگیری پرسنل در CRM را تحلیل کن.',
        icon: PhoneCall,
        requiresWrite: false,
    },
    {
        title: 'اجرای قرعه‌کشی عادلانه کانتر',
        subtitle: 'برنامه نوبت‌دهی چرخشی هفته جدید',
        prompt: 'با توجه به قوانین چرخش نوبت‌دهی کانتر حضوری، قرعه‌کشی جدید را انجام بده (نیازمند تایید).',
        icon: Shuffle,
        requiresWrite: true,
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
        () => `autolead_executive_agent_history_${loggedInUser?.username || 'gm'}`,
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
            // ignore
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
    const [isMemoryOpen, setIsMemoryOpen] = useState(false);
    const [isSkillsOpen, setIsSkillsOpen] = useState(false);

    const [toolsList, setToolsList] = useState<ExecutiveAiToolInfo[]>([]);
    const [toolsLoading, setToolsLoading] = useState(false);
    const [toolsSearch, setToolsSearch] = useState('');
    const [toolsFilter, setToolsFilter] = useState<'all' | 'read' | 'write'>('all');
    const [expandedToolsMsgId, setExpandedToolsMsgId] = useState<string | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);

    // Persistent Memories State
    const [memories, setMemories] = useState<ExecutiveMemoryItem[]>([]);
    const [memoryLoading, setMemoryLoading] = useState(false);
    const [newMemKey, setNewMemKey] = useState('');
    const [newMemContent, setNewMemContent] = useState('');
    const [newMemCat, setNewMemCat] = useState('general');

    // Persistent Skills State
    const [skills, setSkills] = useState<ExecutiveSkillItem[]>([]);
    const [skillsLoading, setSkillsLoading] = useState(false);
    const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
    const [skillTitle, setSkillTitle] = useState('');
    const [skillDesc, setSkillDesc] = useState('');
    const [skillInst, setSkillInst] = useState('');
    const [skillCat, setSkillCat] = useState('custom');

    const bottomRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLTextAreaElement | null>(null);

    useEffect(() => {
        try {
            localStorage.setItem(storageKey, JSON.stringify(messages.slice(-50)));
        } catch {
            // ignore
        }
    }, [messages, storageKey]);

    const refreshStatus = () => {
        getExecutiveAiStatus()
            .then((s) => {
                setStatus(s);
                setStatusError(null);
            })
            .catch((err) => {
                setStatusError(err?.message || 'خطا در بررسی وضعیت ایجنت');
            });
    };

    const loadMemories = async () => {
        setMemoryLoading(true);
        try {
            const res = await getExecutiveMemories();
            setMemories(res.memories || []);
        } catch {
            // keep
        } finally {
            setMemoryLoading(false);
        }
    };

    const loadSkills = async () => {
        setSkillsLoading(true);
        try {
            const res = await getExecutiveSkills();
            setSkills(res.skills || []);
        } catch {
            // keep
        } finally {
            setSkillsLoading(false);
        }
    };

    useEffect(() => {
        refreshStatus();
        loadMemories();
        loadSkills();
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
            // keep
        } finally {
            setToolsLoading(false);
        }
    };

    const handleSend = async (
        customText?: string,
        forceAllowWrite?: boolean,
        pendingApprovalPayload?: { toolName: string; args: Record<string, any> } | null
    ) => {
        const text = String(customText ?? input).trim();
        if (!text && !pendingApprovalPayload && isSending) return;

        const effectiveReadOnly = forceAllowWrite ? false : readOnly;
        if (forceAllowWrite && readOnly) {
            setReadOnly(false);
        }

        if (text && !pendingApprovalPayload) {
            const userMsg: ChatMessage = {
                id: `u-${Date.now()}`,
                role: 'user',
                text,
                createdAt: new Date().toISOString(),
            };
            setMessages((prev) => [...prev, userMsg]);
            setInput('');
        }

        const historyPayload = messages
            .filter((m) => !m.isError)
            .slice(-10)
            .map((m) => ({ role: m.role, text: m.text }));

        setIsSending(true);

        try {
            const resp = await sendExecutiveAiChat({
                message: text,
                history: historyPayload,
                readOnly: effectiveReadOnly,
                pendingApproval: pendingApprovalPayload || null,
            });

            const assistantMsg: ChatMessage = {
                id: `a-${Date.now()}`,
                role: 'assistant',
                text: resp.reply,
                createdAt: new Date().toISOString(),
                toolsUsed: resp.toolsUsed || [],
                elapsedMs: resp.elapsedMs,
                readOnly: resp.readOnly,
                requiresApproval: resp.requiresApproval || null,
            };
            setMessages((prev) => [...prev, assistantMsg]);
            if (resp.toolsUsed?.length) {
                setExpandedToolsMsgId(assistantMsg.id);
            }
            // Refresh memories/skills in case agent self-expanded
            loadMemories();
            loadSkills();
        } catch (err: any) {
            setMessages((prev) => [
                ...prev,
                {
                    id: `e-${Date.now()}`,
                    role: 'assistant',
                    text: err?.message || 'در پردازش درخواست ایجنت خطایی رخ داد.',
                    createdAt: new Date().toISOString(),
                    isError: true,
                },
            ]);
        } finally {
            setIsSending(false);
            setTimeout(() => inputRef.current?.focus(), 60);
        }
    };

    const handleApproveAction = (msgId: string, approval: { toolName: string; args: Record<string, any> }) => {
        setMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, requiresApproval: null } : m))
        );
        handleSend(`تایید نهایی اجرای دستور ${approval.toolName}`, true, approval);
    };

    const handleRejectAction = (msgId: string) => {
        setMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, requiresApproval: null } : m))
        );
        setMessages((prev) => [
            ...prev,
            {
                id: `rej-${Date.now()}`,
                role: 'assistant',
                text: 'عملیات اجرایی با دستور مدیر کل لغو شد.',
                createdAt: new Date().toISOString(),
            },
        ]);
    };

    const handleSaveMemory = async () => {
        if (!newMemKey.trim() || !newMemContent.trim()) return;
        try {
            await saveExecutiveMemoryItem({
                memoryKey: newMemKey.trim(),
                content: newMemContent.trim(),
                category: newMemCat,
                importance: 4,
            });
            setNewMemKey('');
            setNewMemContent('');
            loadMemories();
        } catch (err: any) {
            alert(err?.message || 'خطا در ثبت حافظه');
        }
    };

    const handleDeleteMemory = async (id: string) => {
        try {
            await deleteExecutiveMemoryItem(id);
            loadMemories();
        } catch {
            // ignore
        }
    };

    const handleSaveSkill = async () => {
        if (!skillTitle.trim() || !skillInst.trim()) return;
        try {
            await saveExecutiveSkillItem(
                {
                    title: skillTitle.trim(),
                    description: skillDesc.trim(),
                    instructions: skillInst.trim(),
                    category: skillCat,
                    enabled: true,
                },
                editingSkillId || undefined
            );
            setEditingSkillId(null);
            setSkillTitle('');
            setSkillDesc('');
            setSkillInst('');
            loadSkills();
        } catch (err: any) {
            alert(err?.message || 'خطا در ذخیره مهارت');
        }
    };

    const handleDeleteSkill = async (id: string) => {
        try {
            await deleteExecutiveSkillItem(id);
            loadSkills();
        } catch (err: any) {
            alert(err?.message || 'امکان حذف مهارت‌های سیستمی وجود ندارد.');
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

    return (
        <div className="flex flex-col h-[calc(100dvh-9rem)] lg:h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
            {/* Header */}
            <header className="shrink-0 px-3 sm:px-6 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-sky-600 text-white flex items-center justify-center shrink-0">
                        <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                        <h1 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                            ایجنت هوشمند مدیر ارشد (حافظه + مهارت‌های خودکار و دستی)
                        </h1>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {status
                                ? `متصل به ${status.totalTools} ابزار · ${skills.length} مهارت فعال`
                                : 'مداخله خودمختار با یادگیری مهارت'}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                    {/* ReadOnly vs Full Execution Toggle */}
                    <div className="flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]">
                        <button
                            type="button"
                            onClick={() => setReadOnly(true)}
                            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold transition-colors ${
                                readOnly
                                    ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                            }`}
                            title="فقط تحلیل و گزارش‌گیری بدون تغییر داده‌ها"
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
                            title="حالت ایجنت فعال: تلاش چندمرحله‌ای تا حصول نتیجه با تایید نهایی"
                        >
                            <Zap className="w-3.5 h-3.5" />
                            <span>ایجنت فعال</span>
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => setIsSkillsOpen(true)}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors"
                        title="مدیریت مهارت‌های (Skills) ایجنت"
                    >
                        <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="hidden sm:inline">مهارت‌ها (Skills)</span>
                        {skills.length > 0 && (
                            <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                                {skills.length}
                            </span>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsMemoryOpen(true)}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors"
                        title="مدیریت حافظه بلندمدت ایجنت"
                    >
                        <Brain className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                        <span className="hidden sm:inline">حافظه ایجنت</span>
                        {memories.length > 0 && (
                            <span className="text-[10px] font-black text-purple-600 dark:text-purple-400 tabular-nums">
                                {memories.length}
                            </span>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsRoutingOpen(true)}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors max-w-[170px]"
                        title="تنظیم Custom URL، Route و مدل هوش مصنوعی"
                    >
                        <Route className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="truncate font-mono text-[11px]">
                            {status?.providerMode === 'custom' ? status.model : 'Gemini'}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={openToolsDrawer}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors"
                    >
                        <Wrench className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                        <span className="hidden sm:inline">ابزارها</span>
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

            {/* Server Error Warning */}
            {(status && !status.configured) || statusError ? (
                <div className="shrink-0 mx-3 sm:mx-6 mt-3 px-4 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="leading-relaxed">
                            {statusError ||
                                'کلید پیش‌فرض سرویس تنظیم نشده است. می‌توانید یک Custom URL / Route فعال کنید.'}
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

            {/* Chat Stream */}
            <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-4">
                {messages.length === 0 ? (
                    <div className="max-w-4xl mx-auto pt-4 sm:pt-8 space-y-6">
                        <div className="text-center space-y-2">
                            <h2 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                                ایجنت هوشمند با قابلیت یادگیری مهارت و حافظه خودکار
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-xl mx-auto leading-relaxed">
                                ایجنت می‌تواند خودش حافظه‌اش را گسترش دهد، مهارت‌های جدید (Skills) یاد بگیرد یا توسط شما سفارشی‌سازی شود. در تغییرات داده‌ها نیز پیش از اجرا از شما تایید نهایی می‌گیرد.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                            {AGENT_QUICK_PROMPTS.map((item) => {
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
                                                    نیازمند تایید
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

                                        {/* Human-in-the-Loop Approval Card */}
                                        {msg.requiresApproval && (
                                            <div className="mt-3.5 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700/80 space-y-3">
                                                <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200 text-xs font-black">
                                                    <HelpCircle className="w-4 h-4 text-amber-600 shrink-0" />
                                                    <span>درخواست تایید تغییرات سازمانی پیش از اجرا</span>
                                                </div>
                                                <div className="text-[11px] text-amber-900/80 dark:text-amber-300 leading-relaxed font-mono bg-white/80 dark:bg-slate-900/80 p-2.5 rounded-xl border border-amber-200 dark:border-amber-900 overflow-x-auto" dir="ltr">
                                                    <strong>Tool:</strong> {msg.requiresApproval.toolName}
                                                    <br />
                                                    {JSON.stringify(msg.requiresApproval.args, null, 2)}
                                                </div>
                                                <div className="flex items-center gap-2 justify-end">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRejectAction(msg.id)}
                                                        className="px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors"
                                                    >
                                                        رد عملیات
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleApproveAction(msg.id, msg.requiresApproval!)
                                                        }
                                                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors"
                                                    >
                                                        <CheckCheck className="w-4 h-4" />
                                                        <span>تایید نهایی و اجرا</span>
                                                    </button>
                                                </div>
                                            </div>
                                        )}

                                        {/* Executed Tools Accordion */}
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
                                                    <span>{toolCount} گام استدلال و اجرای ایجنت</span>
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
                                                                    ) : t.status === 'PENDING_APPROVAL' ? (
                                                                        <HelpCircle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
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

                                    {/* Message Footer */}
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
                                    <span>ایجنت در حال استدلال چندمرحله‌ای و جستجو در پایگاه داده و بازار...</span>
                                </div>
                            </div>
                        )}
                        <div ref={bottomRef} />
                    </div>
                )}
            </div>

            {/* Composer */}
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
                        placeholder="دستور خود را به ایجنت بدهید (مثال: قیمت KMC T9 را بررسی کن و در موجودی بروز رسانی کن)..."
                        className="flex-1 resize-none max-h-36 px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 focus:outline-none text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 leading-relaxed"
                    />
                    <button
                        type="submit"
                        disabled={!input.trim() || isSending}
                        className="shrink-0 h-10 w-10 sm:w-auto sm:px-4 rounded-2xl bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-700 disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                        <Send className="w-4 h-4 -rotate-180" />
                        <span className="hidden sm:inline">اجرای ایجنت</span>
                    </button>
                </form>
            </div>

            {/* Skills Management Drawer */}
            {isSkillsOpen && (
                <div
                    className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex justify-start"
                    onClick={() => setIsSkillsOpen(false)}
                >
                    <div
                        className="w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <BookOpen className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                                <div>
                                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                        مهارت‌های ایجنت (Skills)
                                    </h3>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                        دستورالعمل‌های تخصصی که ایجنت به صورت خودکار یا دستی یاد می‌گیرد
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsSkillsOpen(false)}
                                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3 bg-slate-50/50 dark:bg-slate-800/40">
                            <div className="text-xs font-black text-slate-800 dark:text-slate-200">
                                {editingSkillId ? 'ویرایش مهارت' : 'افزودن مهارت دستی جدید'}
                            </div>
                            <div className="space-y-2 text-xs">
                                <input
                                    type="text"
                                    value={skillTitle}
                                    onChange={(e) => setSkillTitle(e.target.value)}
                                    placeholder="عنوان مهارت (مثال: تحلیل پیشرفته قیمت‌گذاری)"
                                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-emerald-500"
                                />
                                <input
                                    type="text"
                                    value={skillDesc}
                                    onChange={(e) => setSkillDesc(e.target.value)}
                                    placeholder="توضیح کوتاه کاربرد..."
                                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-emerald-500"
                                />
                                <textarea
                                    rows={3}
                                    value={skillInst}
                                    onChange={(e) => setSkillInst(e.target.value)}
                                    placeholder="دستورالعمل گام‌به‌گام و تخصصی برای ایجنت..."
                                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-emerald-500 font-mono text-[11px]"
                                />
                                <div className="flex items-center justify-between">
                                    <select
                                        value={skillCat}
                                        onChange={(e) => setSkillCat(e.target.value)}
                                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                                    >
                                        <option value="custom">سفارشی</option>
                                        <option value="pricing">قیمت و بازار</option>
                                        <option value="hr">منابع انسانی</option>
                                        <option value="operations">عملیات</option>
                                    </select>
                                    <div className="flex items-center gap-1.5">
                                        {editingSkillId && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEditingSkillId(null);
                                                    setSkillTitle('');
                                                    setSkillDesc('');
                                                    setSkillInst('');
                                                }}
                                                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                                            >
                                                لغو
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            disabled={!skillTitle.trim() || !skillInst.trim()}
                                            onClick={handleSaveSkill}
                                            className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs transition-colors"
                                        >
                                            <Plus className="w-3.5 h-3.5" />
                                            <span>{editingSkillId ? 'بروزرسانی مهارت' : 'ثبت مهارت'}</span>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 space-y-3">
                            {skillsLoading ? (
                                <div className="flex items-center justify-center py-12 text-xs text-slate-500 gap-2">
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>در حال بارگذاری مهارت‌ها...</span>
                                </div>
                            ) : skills.length === 0 ? (
                                <div className="text-center py-12 text-xs text-slate-400">
                                    هنوز مهارت سفارشی ثبت نشده است.
                                </div>
                            ) : (
                                skills.map((s) => (
                                    <div
                                        key={s.id}
                                        className="p-3 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 space-y-1.5 text-xs shadow-xs"
                                    >
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className="font-black text-slate-900 dark:text-white truncate">
                                                    {s.title}
                                                </span>
                                                {s.isSystem && (
                                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold shrink-0">
                                                        پیش‌فرض
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                {!s.isSystem && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingSkillId(s.id);
                                                                setSkillTitle(s.title);
                                                                setSkillDesc(s.description);
                                                                setSkillInst(s.instructions);
                                                                setSkillCat(s.category);
                                                            }}
                                                            className="text-slate-400 hover:text-sky-600 p-1"
                                                            title="ویرایش مهارت"
                                                        >
                                                            <Edit3 className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteSkill(s.id)}
                                                            className="text-slate-400 hover:text-red-600 p-1"
                                                            title="حذف مهارت"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                        {s.description && (
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                {s.description}
                                            </p>
                                        )}
                                        <pre className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900 text-[10px] font-mono text-slate-700 dark:text-slate-300 max-h-24 overflow-y-auto">
                                            {s.instructions}
                                        </pre>
                                        <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-700/60">
                                            <span>دسته: {s.category}</span>
                                            <span>{formatTime(s.updatedAt)}</span>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Persistent Memory Drawer */}
            {isMemoryOpen && (
                <div
                    className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex justify-start"
                    onClick={() => setIsMemoryOpen(false)}
                >
                    <div
                        className="w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Brain className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                                <div>
                                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                        حافظه بلندمدت ایجنت
                                    </h3>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                        نکات، قوانین و ترجیحاتی که ایجنت در یاد داشت می‌کند
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsMemoryOpen(false)}
                                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3 bg-slate-50/50 dark:bg-slate-800/40">
                            <div className="text-xs font-black text-slate-800 dark:text-slate-200">
                                ثبت یادآوری جدید برای ایجنت
                            </div>
                            <div className="space-y-2 text-xs">
                                <input
                                    type="text"
                                    value={newMemKey}
                                    onChange={(e) => setNewMemKey(e.target.value)}
                                    placeholder="عنوان یا کلید (مثال: سیاست تخفیف KMC)"
                                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-purple-500"
                                />
                                <textarea
                                    rows={2}
                                    value={newMemContent}
                                    onChange={(e) => setNewMemContent(e.target.value)}
                                    placeholder="محتوا یا دستورالعمل مهمی که باید به خاطر بسپارد..."
                                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-purple-500"
                                />
                                <div className="flex items-center justify-between">
                                    <select
                                        value={newMemCat}
                                        onChange={(e) => setNewMemCat(e.target.value)}
                                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                                    >
                                        <option value="general">عمومی</option>
                                        <option value="sales">فروش و قیمت</option>
                                        <option value="hr">منابع انسانی و پرسنل</option>
                                        <option value="policy">سیاست مدیریتی</option>
                                    </select>
                                    <button
                                        type="button"
                                        disabled={!newMemKey.trim() || !newMemContent.trim()}
                                        onClick={handleSaveMemory}
                                        className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-bold text-xs transition-colors"
                                    >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>ذخیره در حافظه</span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 space-y-3">
                            {memoryLoading ? (
                                <div className="flex items-center justify-center py-12 text-xs text-slate-500 gap-2">
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>در حال بارگذاری حافظه...</span>
                                </div>
                            ) : memories.length === 0 ? (
                                <div className="text-center py-12 text-xs text-slate-400">
                                    هنوز خاطره یا نکته‌ای ثبت نشده است.
                                </div>
                            ) : (
                                memories.map((m) => (
                                    <div
                                        key={m.id}
                                        className="p-3 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 space-y-1.5 text-xs shadow-xs"
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="font-black text-slate-900 dark:text-white">
                                                {m.memoryKey}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteMemory(m.id)}
                                                className="text-slate-400 hover:text-red-600 p-1"
                                                title="حذف حافظه"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                                            {m.content}
                                        </p>
                                        <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-700/60">
                                            <span>دسته: {m.category}</span>
                                            <span>{formatTime(m.updatedAt)}</span>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Tools Drawer */}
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
                                    ابزارهای متصل به ایجنت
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
                                    placeholder="جستجو در ابزارها..."
                                    className="w-full pr-9 pl-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:border-sky-500"
                                />
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px]">
                                {[
                                    { id: 'all', label: 'همه' },
                                    { id: 'read', label: 'گزارش‌گیری' },
                                    { id: 'write', label: 'اجرایی (نیازمند تایید)' },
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
                                                        {tool.isWrite ? 'اجرایی (تایید‌دار)' : 'گزارش'}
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

            {/* Custom AI Provider Routing Drawer */}
            <AiProviderRoutingDrawer
                isOpen={isRoutingOpen}
                onClose={() => setIsRoutingOpen(false)}
                onStateChanged={() => refreshStatus()}
            />
        </div>
    );
};

export default ExecutiveAiPage;

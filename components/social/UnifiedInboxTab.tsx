import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    createCrmLeadFromConversation,
    detectMediaTypeFromMime,
    fetchConversationMessages,
    fetchConversations,
    fileToDataUrl,
    replyToConversation,
    searchCrmContacts,
    startNewConversation,
    triggerPollNow,
    updateConversation,
    type OmniChannel,
    type OmniConversation,
    type OmniMediaType,
    type OmniMessage,
} from '../../services/omnichannelClient';
import { formatTehranDateTime } from '../../utils/tehranTime';
import {
    ArrowRight,
    Bot,
    CheckCircle2,
    Loader2,
    MessageSquare,
    Paperclip,
    PauseCircle,
    PlayCircle,
    Plus,
    RefreshCw,
    Search,
    Send,
    UserPlus,
    Users,
    X,
} from 'lucide-react';

interface UnifiedInboxTabProps {
    showToast: (msg: string, type: 'success' | 'error') => void;
}

const CHANNEL_META: Record<OmniChannel, { label: string; short: string; colorClass: string }> = {
    telegram: { label: 'تلگرام', short: 'TG', colorClass: 'text-sky-600 dark:text-sky-400' },
    bale: { label: 'بله', short: 'BL', colorClass: 'text-emerald-600 dark:text-emerald-400' },
    whatsapp: { label: 'واتساپ', short: 'WA', colorClass: 'text-green-600 dark:text-green-400' },
    chatbox: { label: 'چت‌باکس سایت', short: 'WEB', colorClass: 'text-indigo-600 dark:text-indigo-400' },
};

const getToken = () => {
    try {
        return localStorage.getItem('authToken') || sessionStorage.getItem('authToken') || '';
    } catch {
        return '';
    }
};

export const UnifiedInboxTab: React.FC<UnifiedInboxTabProps> = ({ showToast }) => {
    const [conversations, setConversations] = useState<OmniConversation[]>([]);
    const [loadingList, setLoadingList] = useState(false);
    const [channelFilter, setChannelFilter] = useState<'all' | OmniChannel>('all');
    const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved'>('all');
    const [searchText, setSearchText] = useState('');

    const [activeId, setActiveId] = useState<number | null>(null);
    const [activeConv, setActiveConv] = useState<OmniConversation | null>(null);
    const [messages, setMessages] = useState<OmniMessage[]>([]);
    const [crmContact, setCrmContact] = useState<any | null>(null);
    const [loadingThread, setLoadingThread] = useState(false);

    const [replyText, setReplyText] = useState('');
    const [attachment, setAttachment] = useState<{ dataUrl: string; filename: string; mediaType: OmniMediaType } | null>(null);
    const [sending, setSending] = useState(false);
    const [syncingPoll, setSyncingPoll] = useState(false);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const bottomRef = useRef<HTMLDivElement | null>(null);

    // CRM link/create state
    const [crmSearch, setCrmSearch] = useState('');
    const [crmResults, setCrmResults] = useState<any[]>([]);
    const [crmSearching, setCrmSearching] = useState(false);
    const [leadPhone, setLeadPhone] = useState('');
    const [leadCarModel, setLeadCarModel] = useState('');
    const [creatingLead, setCreatingLead] = useState(false);

    // New outbound chat modal
    const [showNewModal, setShowNewModal] = useState(false);
    const [newChannel, setNewChannel] = useState<'telegram' | 'bale' | 'whatsapp'>('telegram');
    const [newChatId, setNewChatId] = useState('');
    const [newDisplayName, setNewDisplayName] = useState('');
    const [newText, setNewText] = useState('');
    const [startingChat, setStartingChat] = useState(false);

    const loadConversations = useCallback(async (silent = false) => {
        if (!silent) setLoadingList(true);
        try {
            const list = await fetchConversations({
                channel: channelFilter,
                status: statusFilter,
                search: searchText.trim() || undefined,
            });
            setConversations(Array.isArray(list) ? list : []);
        } catch (err) {
            if (!silent) showToast(err instanceof Error ? err.message : 'خطا در دریافت گفتگوها', 'error');
        } finally {
            if (!silent) setLoadingList(false);
        }
    }, [channelFilter, statusFilter, searchText, showToast]);

    const loadThread = useCallback(async (id: number, silent = false) => {
        if (!silent) setLoadingThread(true);
        try {
            const data = await fetchConversationMessages(id);
            setActiveConv(data.conversation);
            setMessages(Array.isArray(data.messages) ? data.messages : []);
            setCrmContact(data.crmContact || null);
            setLeadPhone(data.conversation?.phone || '');
        } catch (err) {
            if (!silent) showToast(err instanceof Error ? err.message : 'خطا در بارگذاری پیام‌ها', 'error');
        } finally {
            if (!silent) setLoadingThread(false);
        }
    }, [showToast]);

    useEffect(() => {
        void loadConversations();
        const timer = setInterval(() => {
            void loadConversations(true);
            if (activeId) void loadThread(activeId, true);
        }, 7000);
        return () => clearInterval(timer);
    }, [loadConversations, loadThread, activeId]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages.length, activeId]);

    const handleSelectConv = (id: number) => {
        setActiveId(id);
        void loadThread(id);
        setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, unread_count: 0 } : c)));
    };

    const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
            const dataUrl = await fileToDataUrl(f);
            setAttachment({
                dataUrl,
                filename: f.name,
                mediaType: detectMediaTypeFromMime(f.type || ''),
            });
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در خواندن فایل', 'error');
        } finally {
            e.target.value = '';
        }
    };

    const handleSendReply = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!activeId || (!replyText.trim() && !attachment)) return;
        setSending(true);
        try {
            const res = await replyToConversation(activeId, {
                text: replyText.trim(),
                mediaType: attachment?.mediaType || 'text',
                mediaDataUrl: attachment?.dataUrl,
                mediaFilename: attachment?.filename,
            });
            setMessages((prev) => [...prev, res.message]);
            setReplyText('');
            setAttachment(null);
            void loadConversations(true);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ارسال پاسخ', 'error');
        } finally {
            setSending(false);
        }
    };

    const handleToggleAiPause = async () => {
        if (!activeConv) return;
        try {
            const next = !activeConv.ai_paused;
            await updateConversation(activeConv.id, { aiPaused: next });
            setActiveConv({ ...activeConv, ai_paused: next ? 1 : 0 });
            showToast(next ? 'پاسخگویی هوش مصنوعی برای این چت متوقف شد.' : 'پاسخگویی هوش مصنوعی مجدداً فعال شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در تغییر وضعیت', 'error');
        }
    };

    const handleToggleResolve = async () => {
        if (!activeConv) return;
        try {
            const next = activeConv.status === 'resolved' ? 'open' : 'resolved';
            await updateConversation(activeConv.id, { status: next });
            setActiveConv({ ...activeConv, status: next });
            void loadConversations(true);
            showToast(next === 'resolved' ? 'گفتگو به عنوان پایان‌یافته علامت‌گذاری شد.' : 'گفتگو دوباره باز شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در بروزرسانی گفتگو', 'error');
        }
    };

    const handleCrmSearch = async () => {
        if (!crmSearch.trim()) return;
        setCrmSearching(true);
        try {
            const list = await searchCrmContacts(crmSearch.trim());
            setCrmResults(Array.isArray(list) ? list : []);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در جستجوی CRM', 'error');
        } finally {
            setCrmSearching(false);
        }
    };

    const handleLinkCrm = async (contact: any) => {
        if (!activeConv) return;
        try {
            await updateConversation(activeConv.id, { crmContactId: Number(contact.id) });
            setCrmContact(contact);
            setActiveConv({ ...activeConv, crm_contact_id: Number(contact.id) });
            setCrmResults([]);
            showToast('گفتگو به پرونده مشتری CRM متصل شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در اتصال به CRM', 'error');
        }
    };

    const handleCreateLead = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!activeConv) return;
        setCreatingLead(true);
        try {
            const res = await createCrmLeadFromConversation(activeConv.id, {
                fullName: activeConv.display_name,
                phone: leadPhone.trim(),
                carModel: leadCarModel.trim(),
            });
            showToast(`سرنخ جدید در CRM ثبت شد (کد #${res.crmContactId})`, 'success');
            setLeadCarModel('');
            await loadThread(activeConv.id, true);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ثبت مشتری در CRM', 'error');
        } finally {
            setCreatingLead(false);
        }
    };

    const handlePollNow = async () => {
        setSyncingPoll(true);
        try {
            await triggerPollNow();
            await loadConversations(false);
            showToast('پیام‌های جدید تلگرام و بله بررسی شدند.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در دریافت پیام‌های جدید', 'error');
        } finally {
            setSyncingPoll(false);
        }
    };

    const handleStartNewChat = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newChatId.trim()) return;
        setStartingChat(true);
        try {
            const res = await startNewConversation({
                channel: newChannel,
                externalChatId: newChatId.trim(),
                displayName: newDisplayName.trim() || newChatId.trim(),
                text: newText.trim() || undefined,
            });
            setShowNewModal(false);
            setNewChatId('');
            setNewDisplayName('');
            setNewText('');
            await loadConversations(true);
            handleSelectConv(res.conversationId);
            showToast('گفتگوی جدید ایجاد شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در شروع گفتگو', 'error');
        } finally {
            setStartingChat(false);
        }
    };

    const authMediaSrc = (url?: string | null) => {
        if (!url) return '';
        if (url.startsWith('http://') || url.startsWith('https://')) return url;
        return url;
    };

    const renderMedia = (m: OmniMessage) => {
        if (!m.media_url) return null;
        const src = authMediaSrc(m.media_url);
        if (m.message_type === 'photo') {
            return <img src={src} alt={m.media_filename || 'تصویر'} className="max-w-full sm:max-w-xs rounded-lg border border-slate-200 dark:border-slate-700 mb-1.5" />;
        }
        if (m.message_type === 'video') {
            return <video src={src} controls className="max-w-full sm:max-w-xs rounded-lg border border-slate-200 dark:border-slate-700 mb-1.5" />;
        }
        if (m.message_type === 'voice' || m.message_type === 'audio') {
            return <audio src={src} controls className="w-full max-w-[260px] mb-1.5" />;
        }
        return (
            <a
                href={src}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs underline mb-1"
                data-auth={getToken() ? '1' : '0'}
            >
                <Paperclip className="w-3.5 h-3.5" />
                {m.media_filename || 'دانلود فایل پیوست'}
            </a>
        );
    };

    return (
        <div className="space-y-4 w-full min-w-0">
            {/* Toolbar */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {(
                        [
                            { id: 'all', label: 'همه کانال‌ها' },
                            { id: 'telegram', label: 'تلگرام' },
                            { id: 'bale', label: 'بله' },
                            { id: 'whatsapp', label: 'واتساپ' },
                            { id: 'chatbox', label: 'سایت' },
                        ] as const
                    ).map((opt) => (
                        <button
                            key={opt.id}
                            type="button"
                            onClick={() => setChannelFilter(opt.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                                channelFilter === opt.id
                                    ? 'bg-sky-600 text-white border-sky-600'
                                    : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={handlePollNow}
                        disabled={syncingPoll}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${syncingPoll ? 'animate-spin' : ''}`} />
                        دریافت پیام‌های جدید
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowNewModal(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white whitespace-nowrap shrink-0"
                    >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        گفتگوی جدید
                    </button>
                </div>
            </div>

            {/* Responsive 1 / 2 / 3-Column Unified Inbox Grid */}
            <div className="grid grid-cols-1 md:grid-cols-[248px_minmax(0,1fr)] min-[1400px]:grid-cols-[260px_minmax(0,1fr)_270px] gap-4 min-h-[560px] w-full min-w-0 items-stretch">
                {/* Conversations List */}
                <div
                    className={`${
                        activeConv ? 'hidden md:flex' : 'flex'
                    } flex-col min-w-0 w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden`}
                >
                    <div className="p-3 border-b border-slate-200 dark:border-slate-700 space-y-2 min-w-0">
                        <div className="relative w-full min-w-0">
                            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                type="text"
                                value={searchText}
                                onChange={(e) => setSearchText(e.target.value)}
                                placeholder="جستجو نام، شماره یا متن..."
                                className="w-full min-w-0 min-h-[40px] pr-9 pl-3 py-2 text-xs leading-normal rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-sky-500"
                            />
                        </div>
                        <div className="flex gap-1 text-[11px] min-w-0">
                            {(['all', 'open', 'resolved'] as const).map((st) => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => setStatusFilter(st)}
                                    className={`flex-1 min-w-0 py-1.5 rounded-md font-medium whitespace-nowrap ${
                                        statusFilter === st
                                            ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                                            : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
                                    }`}
                                >
                                    {st === 'all' ? 'همه' : st === 'open' ? 'باز' : 'بسته‌شده'}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex-1 overflow-y-auto overflow-x-hidden divide-y divide-slate-100 dark:divide-slate-700/70 max-h-[560px] min-w-0">
                        {loadingList && conversations.length === 0 ? (
                            <div className="p-8 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
                                <Loader2 className="w-5 h-5 animate-spin" />
                                در حال بارگذاری گفتگوها...
                            </div>
                        ) : conversations.length === 0 ? (
                            <div className="p-8 text-center text-slate-400 text-xs leading-6">
                                هنوز گفتگویی ثبت نشده است. با فعال‌سازی ربات تلگرام/بله، اتصال واتساپ یا چت‌باکس سایت، پیام‌ها اینجا نمایش داده می‌شوند.
                            </div>
                        ) : (
                            conversations.map((conv) => {
                                const meta = CHANNEL_META[conv.channel] || CHANNEL_META.chatbox;
                                const isActive = conv.id === activeId;
                                return (
                                    <button
                                        key={conv.id}
                                        type="button"
                                        onClick={() => handleSelectConv(conv.id)}
                                        className={`w-full min-w-0 text-right p-3 transition flex flex-col gap-1.5 ${
                                            isActive
                                                ? 'bg-sky-50 dark:bg-sky-950/40'
                                                : 'hover:bg-slate-50 dark:hover:bg-slate-700/40'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2 min-w-0 w-full">
                                            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate min-w-0">
                                                {conv.display_name || conv.external_chat_id}
                                            </span>
                                            <span className={`text-[10px] font-bold shrink-0 whitespace-nowrap ${meta.colorClass}`}>
                                                {meta.label}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 min-w-0 w-full">
                                            <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate min-w-0">
                                                {conv.last_message_text || 'بدون پیام'}
                                            </span>
                                            {conv.unread_count > 0 && (
                                                <span className="text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded bg-sky-600 text-white shrink-0">
                                                    {conv.unread_count}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex items-center justify-between gap-2 min-w-0 w-full text-[10px] text-slate-400 tabular-nums">
                                            <span className="truncate min-w-0" dir="ltr">
                                                {conv.crm_contact_id ? `CRM #${conv.crm_contact_id}` : conv.phone || conv.username_handle || '—'}
                                            </span>
                                            <span className="shrink-0 whitespace-nowrap">
                                                {conv.last_message_at ? formatTehranDateTime(conv.last_message_at) : ''}
                                            </span>
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* Chat Thread */}
                <div
                    className={`${
                        activeConv ? 'flex' : 'hidden md:flex'
                    } flex-col min-w-0 w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden`}
                >
                    {!activeConv ? (
                        <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-slate-400 gap-2 min-h-[360px]">
                            <MessageSquare className="w-10 h-10 stroke-[1.5]" />
                            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">یک گفتگو را از ستون کناری انتخاب کنید</p>
                            <p className="text-xs leading-6">پیام‌های تلگرام، بله، واتساپ و چت‌باکس سایت در یک مکان مدیریت می‌شوند.</p>
                        </div>
                    ) : (
                        <>
                            {/* Thread Header */}
                            <div className="p-3.5 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setActiveId(null);
                                            setActiveConv(null);
                                        }}
                                        className="md:hidden shrink-0 inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
                                        aria-label="بازگشت به لیست گفتگوها"
                                    >
                                        <ArrowRight className="w-4 h-4" />
                                    </button>
                                    <div className="min-w-0 flex-1">
                                        <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2 min-w-0">
                                            <span className="truncate">{activeConv.display_name || activeConv.external_chat_id}</span>
                                            <span className={`text-[11px] font-semibold shrink-0 whitespace-nowrap ${CHANNEL_META[activeConv.channel]?.colorClass}`}>
                                                {CHANNEL_META[activeConv.channel]?.label}
                                            </span>
                                        </h3>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate text-right" dir="ltr">
                                            {activeConv.phone || activeConv.username_handle || activeConv.external_chat_id}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={handleToggleAiPause}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 ${
                                            activeConv.ai_paused
                                                ? 'border-amber-300 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30'
                                                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                                        }`}
                                    >
                                        {activeConv.ai_paused ? <PlayCircle className="w-3.5 h-3.5 shrink-0" /> : <PauseCircle className="w-3.5 h-3.5 shrink-0" />}
                                        {activeConv.ai_paused ? 'ازسرگیری AI' : 'توقف AI'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleToggleResolve}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                                    >
                                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                        {activeConv.status === 'resolved' ? 'بازگشایی' : 'پایان گفتگو'}
                                    </button>
                                </div>
                            </div>

                            {/* Messages Area */}
                            <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 space-y-3 bg-slate-50/60 dark:bg-slate-900/40 min-h-[340px] max-h-[500px] min-w-0">
                                {loadingThread ? (
                                    <div className="py-12 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                        در حال دریافت پیام‌ها...
                                    </div>
                                ) : messages.length === 0 ? (
                                    <p className="text-center text-xs text-slate-400 py-10">هنوز پیامی در این گفتگو وجود ندارد.</p>
                                ) : (
                                    messages.map((m) => {
                                        const isOut = m.direction === 'out';
                                        return (
                                            <div key={m.id} className={`flex flex-col min-w-0 ${isOut ? 'items-start' : 'items-end'}`}>
                                                <div
                                                    className={`max-w-[85%] min-w-0 rounded-xl px-3.5 py-2.5 text-xs leading-6 border break-words ${
                                                        isOut
                                                            ? 'bg-sky-600 text-white border-sky-600'
                                                            : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
                                                    }`}
                                                >
                                                    {renderMedia(m)}
                                                    {m.text_content && <p className="whitespace-pre-wrap break-words">{m.text_content}</p>}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2 mt-1 px-1 text-[10px] text-slate-400 tabular-nums">
                                                    <span>
                                                        {m.sender_type === 'ai'
                                                            ? 'هوش مصنوعی'
                                                            : m.sender_type === 'rule'
                                                            ? 'قانون خودکار'
                                                            : m.sender_name || (isOut ? 'اپراتور' : 'مشتری')}
                                                    </span>
                                                    <span className="whitespace-nowrap">{formatTehranDateTime(m.created_at)}</span>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                                <div ref={bottomRef} />
                            </div>

                            {/* Composer */}
                            <form onSubmit={handleSendReply} className="p-3 border-t border-slate-200 dark:border-slate-700 space-y-2 min-w-0">
                                {attachment && (
                                    <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 text-xs min-w-0">
                                        <span className="truncate text-slate-700 dark:text-slate-200 min-w-0">
                                            پیوست: {attachment.filename} ({attachment.mediaType})
                                        </span>
                                        <button type="button" onClick={() => setAttachment(null)} className="text-rose-500 shrink-0">
                                            <X className="w-4 h-4" />
                                        </button>
                                    </div>
                                )}
                                <div className="flex items-center gap-2 min-w-0">
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept="image/*,video/*,audio/*,.pdf,.docx,.xlsx,.txt"
                                        className="hidden"
                                        onChange={handleFilePick}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => fileInputRef.current?.click()}
                                        className="shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
                                        title="پیوست تصویر، ویدئو، صوت یا فایل"
                                    >
                                        <Paperclip className="w-4 h-4" />
                                    </button>
                                    <input
                                        type="text"
                                        value={replyText}
                                        onChange={(e) => setReplyText(e.target.value)}
                                        placeholder="پاسخ خود را بنویسید..."
                                        className="min-w-0 flex-1 w-full min-h-[40px] px-3 py-2 text-xs leading-normal rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-sky-500"
                                    />
                                    <button
                                        type="submit"
                                        disabled={sending || (!replyText.trim() && !attachment)}
                                        className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-4 min-h-[40px] py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold"
                                    >
                                        {sending ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Send className="w-4 h-4 shrink-0" />}
                                        ارسال
                                    </button>
                                </div>
                            </form>
                        </>
                    )}
                </div>

                {/* CRM Panel */}
                <div
                    className={`${
                        activeConv ? 'block' : 'hidden md:block'
                    } md:col-span-2 min-[1400px]:col-span-1 min-w-0 w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-4 overflow-hidden`}
                >
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-white border-b border-slate-100 dark:border-slate-700 pb-3 min-w-0">
                        <Users className="w-4 h-4 text-sky-600 shrink-0" />
                        <span className="truncate">اتصال به CRM</span>
                    </div>

                    {!activeConv ? (
                        <p className="text-xs text-slate-400 leading-6">با انتخاب یک گفتگو، اطلاعات مشتری در CRM نمایش داده می‌شود.</p>
                    ) : crmContact ? (
                        <div className="space-y-2 text-xs min-w-0">
                            <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 space-y-1 min-w-0">
                                <p className="font-bold text-emerald-800 dark:text-emerald-300 break-words">
                                    {crmContact.full_name || crmContact.fullname || crmContact.name || `پرونده #${crmContact.id}`}
                                </p>
                                <p className="text-slate-600 dark:text-slate-300 font-mono text-right break-all" dir="ltr">
                                    {crmContact.phone || crmContact.mobile || '—'}
                                </p>
                                {crmContact.car_model && (
                                    <p className="text-slate-600 dark:text-slate-400 break-words">خودرو مورد نظر: {crmContact.car_model}</p>
                                )}
                                {crmContact.status && (
                                    <p className="text-slate-600 dark:text-slate-400 break-words">وضعیت: {crmContact.status}</p>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 min-[1400px]:grid-cols-1 gap-5 min-w-0">
                            {/* Search Existing CRM Contact */}
                            <div className="space-y-2.5 min-w-0">
                                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                                    اتصال به مشتری موجود
                                </label>
                                <div className="flex items-center gap-1.5 min-w-0 w-full">
                                    <input
                                        type="text"
                                        value={crmSearch}
                                        onChange={(e) => setCrmSearch(e.target.value)}
                                        placeholder="نام یا موبایل..."
                                        className="min-w-0 flex-1 w-full min-h-[40px] px-3 py-2 text-xs leading-normal rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-sky-500"
                                    />
                                    <button
                                        type="button"
                                        onClick={handleCrmSearch}
                                        disabled={crmSearching}
                                        className="shrink-0 whitespace-nowrap min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-semibold transition"
                                    >
                                        {crmSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'جستجو'}
                                    </button>
                                </div>
                                {crmResults.length > 0 && (
                                    <div className="border border-slate-200 dark:border-slate-700 rounded-lg divide-y divide-slate-100 dark:divide-slate-700 max-h-40 overflow-y-auto min-w-0">
                                        {crmResults.map((cnt) => (
                                            <button
                                                key={cnt.id}
                                                type="button"
                                                onClick={() => handleLinkCrm(cnt)}
                                                className="w-full min-w-0 text-right p-2 text-xs hover:bg-sky-50 dark:hover:bg-sky-950/30"
                                            >
                                                <div className="font-bold truncate">{cnt.full_name || cnt.fullname || cnt.name || `#${cnt.id}`}</div>
                                                <div className="text-[11px] text-slate-500 font-mono truncate text-right" dir="ltr">{cnt.phone || cnt.mobile || ''}</div>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Create New Lead */}
                            <form
                                onSubmit={handleCreateLead}
                                className="space-y-2.5 min-w-0 pt-4 md:pt-0 md:pr-5 md:border-r min-[1400px]:pt-4 min-[1400px]:pr-0 min-[1400px]:border-r-0 border-t md:border-t-0 min-[1400px]:border-t border-slate-100 dark:border-slate-700"
                            >
                                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                                    <UserPlus className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                                    <span>ثبت به عنوان سرنخ جدید CRM</span>
                                </label>
                                <input
                                    type="tel"
                                    dir="ltr"
                                    value={leadPhone}
                                    onChange={(e) => setLeadPhone(e.target.value)}
                                    placeholder="09123456789"
                                    className="w-full min-w-0 min-h-[40px] px-3 py-2 text-xs font-mono leading-normal rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-sky-500"
                                />
                                <input
                                    type="text"
                                    value={leadCarModel}
                                    onChange={(e) => setLeadCarModel(e.target.value)}
                                    placeholder="خودروی درخواستی (اختیاری)"
                                    className="w-full min-w-0 min-h-[40px] px-3 py-2 text-xs leading-normal rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-sky-500"
                                />
                                <button
                                    type="submit"
                                    disabled={creatingLead}
                                    className="w-full min-h-[40px] py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold disabled:opacity-50 whitespace-nowrap"
                                >
                                    {creatingLead ? 'در حال ثبت...' : 'ایجاد پرونده در CRM'}
                                </button>
                            </form>
                        </div>
                    )}
                </div>
            </div>

            {/* New Outbound Chat Modal */}
            {showNewModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
                    <form
                        onSubmit={handleStartNewChat}
                        className="w-full max-w-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                                <Bot className="w-4 h-4 text-sky-600" />
                                شروع گفتگوی جدید
                            </h3>
                            <button type="button" onClick={() => setShowNewModal(false)} className="text-slate-400">
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            {(['telegram', 'bale', 'whatsapp'] as const).map((ch) => (
                                <button
                                    key={ch}
                                    type="button"
                                    onClick={() => setNewChannel(ch)}
                                    className={`py-2 rounded-lg text-xs font-bold border ${
                                        newChannel === ch
                                            ? 'bg-sky-600 text-white border-sky-600'
                                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                    }`}
                                >
                                    {ch === 'telegram' ? 'تلگرام' : ch === 'bale' ? 'بله' : 'واتساپ'}
                                </button>
                            ))}
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">
                                {newChannel === 'whatsapp' ? 'شماره موبایل (مثال: 09123456789)' : 'شناسه عددی چت (Chat ID)'}
                            </label>
                            <input
                                type="text"
                                dir="ltr"
                                required
                                value={newChatId}
                                onChange={(e) => setNewChatId(e.target.value)}
                                className="w-full min-w-0 min-h-[40px] px-3 py-2 text-xs font-mono leading-normal rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">نام نمایشی</label>
                            <input
                                type="text"
                                value={newDisplayName}
                                onChange={(e) => setNewDisplayName(e.target.value)}
                                className="w-full min-w-0 min-h-[40px] px-3 py-2 text-xs leading-normal rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">پیام اولیه (اختیاری)</label>
                            <textarea
                                rows={3}
                                value={newText}
                                onChange={(e) => setNewText(e.target.value)}
                                className="w-full min-w-0 px-3 py-2 text-xs leading-normal rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-sky-500"
                            />
                        </div>
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setShowNewModal(false)} className="px-4 min-h-[38px] py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                                انصراف
                            </button>
                            <button type="submit" disabled={startingChat} className="px-4 min-h-[38px] py-2 text-xs font-bold rounded-lg bg-sky-600 text-white disabled:opacity-50">
                                {startingChat ? 'در حال ایجاد...' : 'ایجاد و ارسال'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
};

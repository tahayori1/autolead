import { getApiBaseUrl } from '../utils/runtimeConfig';

export type OmniChannel = 'telegram' | 'bale' | 'whatsapp' | 'chatbox';
export type OmniMediaType = 'text' | 'photo' | 'video' | 'voice' | 'audio' | 'document';

const getToken = (): string | null => {
    try {
        return localStorage.getItem('authToken') || sessionStorage.getItem('authToken');
    } catch {
        return null;
    }
};

const authHeaders = (): HeadersInit => {
    const token = getToken();
    return {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
};

const parseJsonOrThrow = async <T = any>(res: Response, fallback: string): Promise<T> => {
    const text = await res.text();
    let data: any = {};
    try {
        data = text ? JSON.parse(text) : {};
    } catch {
        data = {};
    }
    if (!res.ok) {
        throw new Error(data?.message || data?.error || fallback);
    }
    return data as T;
};

export const fileToDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('خطا در خواندن فایل پیوست'));
        reader.readAsDataURL(file);
    });

export const detectMediaTypeFromMime = (mime: string): OmniMediaType => {
    if (mime.startsWith('image/')) return 'photo';
    if (mime.startsWith('video/')) return 'video';
    if (mime.includes('ogg')) return 'voice';
    if (mime.startsWith('audio/')) return 'audio';
    return 'document';
};

export interface OmniConfig {
    hasTelegramToken: boolean;
    telegramTokenHint: string | null;
    telegramProxyUrl: string;
    hasTelegramProxy: boolean;
    telegramProxyEnabled: boolean;
    telegramPollingEnabled: boolean;
    hasBaleToken: boolean;
    baleTokenHint: string | null;
    balePollingEnabled: boolean;
    autoReplyEnabled: boolean;
    aiEnabled: boolean;
    geminiAvailable: boolean;
    aiSystemPrompt: string;
    aiIncludeInventory: boolean;
    aiIncludePrices: boolean;
    aiChannels: string[];
    globalOverrideEnabled: boolean;
    globalOverrideMessage: string;
    globalOverrideChannels: string[];
    globalOverrideStartHour: number | null;
    globalOverrideEndHour: number | null;
    chatboxEnabled: boolean;
    chatboxTitle: string;
    chatboxWelcome: string;
    chatboxPrimaryColor: string;
    chatboxAllowedOrigins: string;
    updatedAt?: string;
}

export interface OmniChannelTarget {
    id: number;
    platform: 'telegram' | 'bale';
    chat_id: string;
    title: string;
    username?: string | null;
    chat_type: string;
    is_active: number;
    created_by?: string | null;
    created_at?: string;
}

export interface OmniConversation {
    id: number;
    channel: OmniChannel;
    external_chat_id: string;
    owner_username: string;
    display_name: string;
    username_handle?: string | null;
    phone?: string | null;
    crm_contact_id?: number | null;
    last_message_text?: string | null;
    last_message_at?: string | null;
    unread_count: number;
    ai_paused: number;
    status: 'open' | 'resolved';
    updated_at?: string;
}

export interface OmniMessage {
    id: number;
    conversation_id: number;
    channel: OmniChannel;
    direction: 'in' | 'out';
    sender_type: 'user' | 'agent' | 'bot' | 'ai' | 'rule';
    sender_name?: string | null;
    message_type: OmniMediaType;
    text_content?: string | null;
    media_url?: string | null;
    media_mime?: string | null;
    media_filename?: string | null;
    status: string;
    created_at: string;
}

export interface OmniAutoReplyRule {
    id: number;
    name: string;
    enabled: number;
    priority: number;
    channel: string;
    match_type: 'equals' | 'contains' | 'starts_with' | 'all';
    trigger_keyword: string;
    reply_text: string;
    include_inventory: number;
    include_prices: number;
}

export interface OmniBroadcastLog {
    id: number;
    platform: 'telegram' | 'bale';
    target_chat_ids_json: string;
    media_type: OmniMediaType;
    text_content?: string | null;
    media_url?: string | null;
    results_json?: string | null;
    sent_by?: string | null;
    created_at: string;
}

export interface OmniStats {
    conversationsByChannel: Array<{ channel: string; total: number; unread: number }>;
    channelsByPlatform: Array<{ platform: string; total: number }>;
    activeRules: number;
    totalBroadcasts: number;
    status: {
        telegramConfigured: boolean;
        telegramProxyEnabled: boolean;
        telegramPolling: boolean;
        baleConfigured: boolean;
        balePolling: boolean;
        aiEnabled: boolean;
        geminiAvailable: boolean;
        autoReplyEnabled: boolean;
        globalOverrideEnabled: boolean;
        chatboxEnabled: boolean;
    };
}

export interface WhatsAppStatus {
    username: string;
    status: 'disconnected' | 'connecting' | 'qr' | 'connected';
    qrDataUrl: string | null;
    phoneNumber: string | null;
    pushName: string | null;
    lastError: string | null;
    syncedChatsCount: number;
}

const base = () => getApiBaseUrl();

export const fetchOmniStats = async (): Promise<OmniStats> =>
    parseJsonOrThrow(await fetch(`${base()}/omni/stats`, { headers: authHeaders() }), 'خطا در دریافت آمار');

export const fetchOmniConfig = async (): Promise<OmniConfig> =>
    parseJsonOrThrow(await fetch(`${base()}/omni/config`, { headers: authHeaders() }), 'خطا در دریافت تنظیمات');

export const saveOmniConfig = async (payload: Record<string, any>): Promise<{ success: boolean; message: string }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/config`, {
            method: 'PUT',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در ذخیره تنظیمات'
    );

export const testTelegramBot = async (payload?: {
    telegramBotToken?: string;
    telegramProxyUrl?: string;
    telegramProxyEnabled?: boolean;
}): Promise<{ success: boolean; bot: any }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/telegram/test`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload || {}),
        }),
        'تست اتصال ربات تلگرام ناموفق بود'
    );

export const testBaleBot = async (payload?: { baleBotToken?: string }): Promise<{ success: boolean; bot: any }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/bale/test`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload || {}),
        }),
        'تست اتصال ربات بله ناموفق بود'
    );

export const fetchOmniChannels = async (platform?: 'telegram' | 'bale'): Promise<OmniChannelTarget[]> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/channels${platform ? `?platform=${platform}` : ''}`, { headers: authHeaders() }),
        'خطا در دریافت کانال‌ها'
    );

export const addOmniChannel = async (payload: {
    platform: 'telegram' | 'bale';
    chatId: string;
    title?: string;
    chatType?: string;
}): Promise<{ success: boolean; channel: OmniChannelTarget }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/channels`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در ثبت کانال/گروه'
    );

export const deleteOmniChannel = async (id: number): Promise<void> => {
    await parseJsonOrThrow(
        await fetch(`${base()}/omni/channels/${id}`, { method: 'DELETE', headers: authHeaders() }),
        'خطا در حذف کانال'
    );
};

export const publishToChannels = async (payload: {
    platform: 'telegram' | 'bale';
    targetChatIds: string[];
    text?: string;
    mediaType?: OmniMediaType;
    mediaUrl?: string;
    mediaDataUrl?: string;
    mediaFilename?: string;
}): Promise<{ success: boolean; sent: number; failed: number; results: Array<{ chatId: string; ok: boolean; error?: string }> }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/channels/publish`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در انتشار محتوا'
    );

export const fetchBroadcastLogs = async (): Promise<OmniBroadcastLog[]> =>
    parseJsonOrThrow(await fetch(`${base()}/omni/broadcast-logs`, { headers: authHeaders() }), 'خطا در دریافت تاریخچه');

export const fetchConversations = async (params?: {
    channel?: string;
    search?: string;
    status?: string;
}): Promise<OmniConversation[]> => {
    const qs = new URLSearchParams();
    if (params?.channel && params.channel !== 'all') qs.set('channel', params.channel);
    if (params?.search) qs.set('search', params.search);
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    const q = qs.toString();
    return parseJsonOrThrow(
        await fetch(`${base()}/omni/conversations${q ? `?${q}` : ''}`, { headers: authHeaders() }),
        'خطا در دریافت گفتگوها'
    );
};

export const fetchConversationMessages = async (
    convId: number
): Promise<{ conversation: OmniConversation; messages: OmniMessage[]; crmContact: any | null }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/conversations/${convId}/messages`, { headers: authHeaders() }),
        'خطا در دریافت پیام‌ها'
    );

export const replyToConversation = async (
    convId: number,
    payload: {
        text?: string;
        mediaType?: OmniMediaType;
        mediaUrl?: string;
        mediaDataUrl?: string;
        mediaFilename?: string;
    }
): Promise<{ success: boolean; message: OmniMessage }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/conversations/${convId}/reply`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در ارسال پاسخ'
    );

export const updateConversation = async (
    convId: number,
    payload: { aiPaused?: boolean; status?: 'open' | 'resolved'; crmContactId?: number | null; phone?: string }
): Promise<void> => {
    await parseJsonOrThrow(
        await fetch(`${base()}/omni/conversations/${convId}`, {
            method: 'PATCH',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در بروزرسانی گفتگو'
    );
};

export const startNewConversation = async (payload: {
    channel: 'telegram' | 'bale' | 'whatsapp';
    externalChatId: string;
    displayName?: string;
    text?: string;
}): Promise<{ success: boolean; conversationId: number }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/conversations/start`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در شروع گفتگو'
    );

export const searchCrmContacts = async (q: string): Promise<any[]> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/crm/search-contacts?q=${encodeURIComponent(q)}`, { headers: authHeaders() }),
        'خطا در جستجوی CRM'
    );

export const createCrmLeadFromConversation = async (
    convId: number,
    payload: { fullName?: string; phone?: string; carModel?: string; notes?: string }
): Promise<{ success: boolean; crmContactId: number }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/conversations/${convId}/create-lead`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در ثبت مشتری در CRM'
    );

export const fetchAutoReplyRules = async (): Promise<OmniAutoReplyRule[]> =>
    parseJsonOrThrow(await fetch(`${base()}/omni/rules`, { headers: authHeaders() }), 'خطا در دریافت قوانین');

export const createAutoReplyRule = async (payload: {
    name: string;
    enabled: boolean;
    priority: number;
    channel: string;
    matchType: 'equals' | 'contains' | 'starts_with' | 'all';
    triggerKeyword: string;
    replyText: string;
    includeInventory: boolean;
    includePrices: boolean;
}): Promise<{ success: boolean; id: number }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/rules`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در ایجاد قانون'
    );

export const updateAutoReplyRule = async (
    id: number,
    payload: {
        name: string;
        enabled: boolean;
        priority: number;
        channel: string;
        matchType: 'equals' | 'contains' | 'starts_with' | 'all';
        triggerKeyword: string;
        replyText: string;
        includeInventory: boolean;
        includePrices: boolean;
    }
): Promise<void> => {
    await parseJsonOrThrow(
        await fetch(`${base()}/omni/rules/${id}`, {
            method: 'PUT',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در ویرایش قانون'
    );
};

export const deleteAutoReplyRule = async (id: number): Promise<void> => {
    await parseJsonOrThrow(
        await fetch(`${base()}/omni/rules/${id}`, { method: 'DELETE', headers: authHeaders() }),
        'خطا در حذف قانون'
    );
};

export const testAutomationReply = async (payload: {
    text: string;
    channel: OmniChannel;
}): Promise<{ matched: boolean; result: { reply: string; source: string; ruleName?: string } | null }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/omni/automation/test`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در تست پاسخگویی هوشمند'
    );

export const triggerPollNow = async (): Promise<void> => {
    await parseJsonOrThrow(
        await fetch(`${base()}/omni/poll-now`, { method: 'POST', headers: authHeaders() }),
        'خطا در همگام‌سازی پیام‌ها'
    );
};

// Per-user WhatsApp Web API (Baileys)
export const fetchWhatsAppStatus = async (): Promise<WhatsAppStatus> =>
    parseJsonOrThrow(await fetch(`${base()}/whatsapp/status`, { headers: authHeaders() }), 'خطا در دریافت وضعیت واتساپ');

export const connectWhatsApp = async (): Promise<{ success: boolean; status: string; qrDataUrl: string | null }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/whatsapp/connect`, { method: 'POST', headers: authHeaders() }),
        'خطا در اتصال به واتساپ'
    );

export const logoutWhatsApp = async (): Promise<void> => {
    await parseJsonOrThrow(
        await fetch(`${base()}/whatsapp/logout`, { method: 'POST', headers: authHeaders() }),
        'خطا در خروج از واتساپ'
    );
};

export const sendWhatsAppMessage = async (payload: {
    to: string;
    text?: string;
    mediaType?: OmniMediaType;
    mediaDataUrl?: string;
    mediaFilename?: string;
}): Promise<{ success: boolean; externalMessageId?: string }> =>
    parseJsonOrThrow(
        await fetch(`${base()}/whatsapp/send`, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(payload),
        }),
        'خطا در ارسال پیام واتساپ'
    );

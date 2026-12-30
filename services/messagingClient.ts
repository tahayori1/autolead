import { getApiBaseUrl } from '../utils/runtimeConfig';

const BASE = () => getApiBaseUrl();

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
        ...(token ? { Authorization: `Bearer ${token}` } : {})
    };
};

const parseJsonOrThrow = async (res: Response, fallback: string) => {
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
    return data;
};

export type SmsProviderType = 'custom_json' | 'kavenegar' | 'melipayamak' | 'ippanel';

export interface MessagingConfigPublic {
    hasSafirApiKey: boolean;
    safirApiKeyHint: string | null;
    safirBotId: number | null;
    secondaryBotId: number | null;
    hasBotToken: boolean;
    botTokenHint: string | null;
    smsProvider: SmsProviderType;
    smsApiUrl: string;
    hasSmsApiKey: boolean;
    smsApiKeyHint: string | null;
    smsSender: string;
    smsOtpPatternCode: string;
    otpEnabled: boolean;
    otpBaleEnabled: boolean;
    otpSmsEnabled: boolean;
    otpDefaultChannel: 'bale' | 'sms';
    otpTtlSeconds: number;
    safirConfigured: boolean;
    smsConfigured: boolean;
    updatedBy: string | null;
    updatedAt: string | null;
}

export interface MessagingConfigUpdatePayload {
    safirApiKey?: string;
    clearSafirApiKey?: boolean;
    safirBotId?: number | string;
    secondaryBotId?: number | string;
    botToken?: string;
    clearBotToken?: boolean;
    smsProvider?: SmsProviderType;
    smsApiUrl?: string;
    smsApiKey?: string;
    clearSmsApiKey?: boolean;
    smsSender?: string;
    smsOtpPatternCode?: string;
    otpEnabled?: boolean;
    otpBaleEnabled?: boolean;
    otpSmsEnabled?: boolean;
    otpDefaultChannel?: 'bale' | 'sms';
    otpTtlSeconds?: number;
}

export interface RuleCondition {
    field: string;
    operator: 'equals' | 'not_equals' | 'contains' | 'gte' | 'lte' | 'is_true' | 'in';
    value: string;
}

export interface MessagingRule {
    id: string;
    name: string;
    description: string;
    enabled: boolean;
    audience: 'crm_customers' | 'staff' | 'custom';
    channel: 'bale' | 'sms' | 'both';
    baleBotId: number | null;
    conditions: RuleCondition[];
    messageTemplate: string;
    triggerType: 'manual' | 'event' | 'scheduled';
    eventName: string;
    createdBy?: string | null;
    createdByName?: string | null;
    updatedBy?: string | null;
    updatedByName?: string | null;
    lastRunAt?: string | null;
    lastRunCount: number;
    createdAt?: string | null;
    updatedAt?: string | null;
}

export interface DirectoryRecipient {
    id: string | number;
    name: string;
    phone: string;
    carModel?: string;
    status?: string;
    username?: string;
    renderedPreview?: string;
}

export interface ServerMessageLog {
    id: string;
    type: 'BALE' | 'SMS' | 'BALE_BOT';
    kind: 'SINGLE' | 'BULK' | 'OTP' | 'RULE';
    ruleId: string | null;
    recipientName: string;
    recipientNumber: string;
    message: string;
    botId: number | null;
    providerMessageId: string | null;
    status: 'SENT' | 'FAILED';
    errorMessage: string | null;
    sender: string;
    sentAt: string;
}

export interface ServerMessageTemplate {
    id: string;
    title: string;
    category: string;
    channel: 'ALL' | 'BALE' | 'SMS';
    content: string;
    createdBy?: string;
    createdAt?: string;
}

export interface OtpOptions {
    enabled: boolean;
    channels: { bale: boolean; sms: boolean };
    defaultChannel: 'bale' | 'sms';
    ttlSeconds: number;
}

// --- Public OTP Auth ---

export async function getOtpOptions(): Promise<OtpOptions> {
    const res = await fetch(`${BASE()}/auth/otp/options`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
    });
    return parseJsonOrThrow(res, 'خطا در بررسی وضعیت ورود OTP');
}

export async function requestLoginOtp(
    identifier: string,
    channel: 'bale' | 'sms'
): Promise<{ success: boolean; channel: 'bale' | 'sms'; maskedPhone: string; expiresInSeconds: number; message: string }> {
    const res = await fetch(`${BASE()}/auth/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, channel })
    });
    return parseJsonOrThrow(res, 'خطا در ارسال کد یکبار مصرف');
}

export async function verifyLoginOtp(
    identifier: string,
    code: string
): Promise<{ token: string; id: number; username: string; full_name?: string; isAdmin?: number }> {
    const res = await fetch(`${BASE()}/auth/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, code })
    });
    const data = await parseJsonOrThrow(res, 'کد یکبار مصرف نامعتبر است');
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.token || !row?.id) {
        throw new Error('پاسخ ورود از سرور ناقص است.');
    }
    return row;
}

// --- Config & Bale Bot ---

export async function getMessagingConfig(): Promise<MessagingConfigPublic> {
    const res = await fetch(`${BASE()}/messaging/config`, {
        method: 'GET',
        headers: authHeaders()
    });
    return parseJsonOrThrow(res, 'خطا در دریافت تنظیمات پیام‌رسان');
}

export async function saveMessagingConfig(
    payload: MessagingConfigUpdatePayload
): Promise<{ success: boolean; config: MessagingConfigPublic }> {
    const res = await fetch(`${BASE()}/messaging/config`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(payload)
    });
    return parseJsonOrThrow(res, 'خطا در ذخیره تنظیمات پیام‌رسان');
}

export async function testBaleBotConnection(botToken?: string): Promise<{ ok: boolean; bot: { id: number; username?: string; first_name?: string } }> {
    const res = await fetch(`${BASE()}/bale/test-bot`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(botToken ? { botToken } : {})
    });
    return parseJsonOrThrow(res, 'اتصال به ربات بله ناموفق بود');
}

export async function sendBaleBotChatMessage(chatId: string, text: string, recipientName?: string) {
    const res = await fetch(`${BASE()}/bale/bot/send`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ chat_id: chatId, text, recipientName })
    });
    return parseJsonOrThrow(res, 'خطا در ارسال پیام از طریق ربات بله');
}

// --- Bale Safir v3 & SMS Dispatch ---

export async function sendBaleSafirSingle(params: {
    phone: string;
    recipientName?: string;
    text?: string;
    otp?: string;
    botId?: number | null;
}) {
    const messageData =
        params.otp !== undefined
            ? { otp_message: { otp: params.otp } }
            : { message: { text: params.text || '' } };
    const res = await fetch(`${BASE()}/bale/send`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
            phone_number: params.phone,
            recipientName: params.recipientName,
            bot_id: params.botId || undefined,
            message_data: messageData
        })
    });
    return parseJsonOrThrow(res, 'خطا در ارسال پیام بله');
}

export async function sendBaleSafirBulk(params: {
    recipients: Array<{ phone: string; name?: string }>;
    message: string;
    botId?: number | null;
}): Promise<{ success: boolean; total: number; sent: number; failed: number; results: any[] }> {
    const res = await fetch(`${BASE()}/bale/send-bulk`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
            recipients: params.recipients,
            message: params.message,
            bot_id: params.botId || undefined
        })
    });
    return parseJsonOrThrow(res, 'خطا در ارسال انبوه پیام بله');
}

export async function sendSmsSingle(params: {
    phone: string;
    recipientName?: string;
    message?: string;
    otp?: string;
}) {
    const res = await fetch(`${BASE()}/sms/send`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
            number: params.phone,
            recipientName: params.recipientName,
            message: params.message,
            otp: params.otp
        })
    });
    return parseJsonOrThrow(res, 'خطا در ارسال پیامک');
}

export async function sendSmsBulk(params: {
    recipients: Array<{ phone: string; name?: string }>;
    message: string;
}): Promise<{ success: boolean; total: number; sent: number; failed: number; results: any[] }> {
    const res = await fetch(`${BASE()}/sms/bulksend`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
            recipients: params.recipients,
            message: params.message
        })
    });
    return parseJsonOrThrow(res, 'خطا در ارسال انبوه پیامک');
}

// --- Directory Lookup ---

export async function fetchMessagingRecipients(
    audience: 'crm_customers' | 'staff',
    query = ''
): Promise<DirectoryRecipient[]> {
    const params = new URLSearchParams({ audience });
    if (query.trim()) params.set('q', query.trim());
    const res = await fetch(`${BASE()}/messaging/recipients?${params.toString()}`, {
        method: 'GET',
        headers: authHeaders()
    });
    return parseJsonOrThrow(res, 'خطا در دریافت لیست مخاطبین');
}

// --- Rules CRUD + Preview + Run ---

export async function getMessagingRules(): Promise<MessagingRule[]> {
    const res = await fetch(`${BASE()}/messaging/rules`, { method: 'GET', headers: authHeaders() });
    return parseJsonOrThrow(res, 'خطا در دریافت قوانین ارسال پیام');
}

export async function createMessagingRule(
    payload: Omit<MessagingRule, 'id' | 'lastRunCount' | 'lastRunAt' | 'createdAt' | 'updatedAt'>
): Promise<{ success: boolean; id: string }> {
    const res = await fetch(`${BASE()}/messaging/rules`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload)
    });
    return parseJsonOrThrow(res, 'خطا در ثبت قانون');
}

export async function updateMessagingRule(
    id: string,
    payload: Partial<MessagingRule>
): Promise<{ success: boolean; id: string }> {
    const res = await fetch(`${BASE()}/messaging/rules/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(payload)
    });
    return parseJsonOrThrow(res, 'خطا در بروزرسانی قانون');
}

export async function deleteMessagingRule(id: string): Promise<void> {
    const res = await fetch(`${BASE()}/messaging/rules/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders()
    });
    await parseJsonOrThrow(res, 'خطا در حذف قانون');
}

export async function previewDraftRule(payload: {
    audience: 'crm_customers' | 'staff' | 'custom';
    conditions: RuleCondition[];
    messageTemplate: string;
}): Promise<{ count: number; sample: DirectoryRecipient[] }> {
    const res = await fetch(`${BASE()}/messaging/rules/preview-draft`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload)
    });
    return parseJsonOrThrow(res, 'خطا در پیش‌نمایش گیرندگان قانون');
}

export async function previewSavedRule(
    id: string
): Promise<{ count: number; sample: DirectoryRecipient[] }> {
    const res = await fetch(`${BASE()}/messaging/rules/${encodeURIComponent(id)}/preview`, {
        method: 'POST',
        headers: authHeaders()
    });
    return parseJsonOrThrow(res, 'خطا در پیش‌نمایش قانون');
}

export async function runMessagingRule(
    id: string
): Promise<{ success: boolean; matchedCount: number; processed: number; sent: number; failed: number }> {
    const res = await fetch(`${BASE()}/messaging/rules/${encodeURIComponent(id)}/run`, {
        method: 'POST',
        headers: authHeaders()
    });
    return parseJsonOrThrow(res, 'خطا در اجرای قانون ارسال پیام');
}

// --- Logs & Templates ---

export async function getServerMessagingLogs(filters?: {
    channel?: string;
    kind?: string;
    status?: string;
}): Promise<ServerMessageLog[]> {
    const params = new URLSearchParams();
    if (filters?.channel) params.set('channel', filters.channel);
    if (filters?.kind) params.set('kind', filters.kind);
    if (filters?.status) params.set('status', filters.status);
    const res = await fetch(`${BASE()}/messaging/logs?${params.toString()}`, {
        method: 'GET',
        headers: authHeaders()
    });
    return parseJsonOrThrow(res, 'خطا در دریافت تاریخچه ارسال‌ها');
}

export async function getServerMessagingTemplates(): Promise<ServerMessageTemplate[]> {
    const res = await fetch(`${BASE()}/messaging/templates`, {
        method: 'GET',
        headers: authHeaders()
    });
    return parseJsonOrThrow(res, 'خطا در دریافت قالب‌های پیام');
}

export async function saveServerMessagingTemplate(payload: {
    title: string;
    category: string;
    channel: 'ALL' | 'BALE' | 'SMS';
    content: string;
}): Promise<ServerMessageTemplate> {
    const res = await fetch(`${BASE()}/messaging/templates`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload)
    });
    return parseJsonOrThrow(res, 'خطا در ذخیره قالب پیام');
}

export async function deleteServerMessagingTemplate(id: string): Promise<void> {
    const res = await fetch(`${BASE()}/messaging/templates/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders()
    });
    await parseJsonOrThrow(res, 'خطا در حذف قالب پیام');
}

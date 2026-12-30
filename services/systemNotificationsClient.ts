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
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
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

export type NotificationChannelMode = 'bale' | 'sms' | 'both';
export type NotificationTargetMode =
    | 'admins'
    | 'role'
    | 'users'
    | 'event_owner'
    | 'customer'
    | 'all_staff'
    | 'mixed';

export interface SystemNotificationRule {
    event_key: string;
    label: string;
    category: string;
    enabled: boolean;
    channels: NotificationChannelMode;
    target_mode: NotificationTargetMode;
    target_roles: string[];
    target_usernames: string[];
    template: string;
    schedule_time: string | null;
    survey_url: string | null;
    survey_cooldown_days: number;
    updated_by?: string | null;
    updated_at?: string | null;
}

export interface SystemNotificationLogItem {
    id: string;
    event_key: string;
    channel: string;
    recipient_name?: string | null;
    recipient_phone?: string | null;
    message_preview?: string | null;
    status: string;
    error_message?: string | null;
    created_at: string;
}

export const getSystemNotificationRules = async (): Promise<SystemNotificationRule[]> => {
    const res = await fetch(`${BASE()}/system-notifications/rules`, {
        headers: authHeaders(),
    });
    const data = await parseJsonOrThrow(res, 'خطا در دریافت قوانین اطلاع‌رسانی سیستم.');
    return Array.isArray(data) ? data : [];
};

export const updateSystemNotificationRule = async (
    eventKey: string,
    payload: Partial<SystemNotificationRule>
): Promise<SystemNotificationRule> => {
    const res = await fetch(`${BASE()}/system-notifications/rules/${encodeURIComponent(eventKey)}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در ذخیره قانون اطلاع‌رسانی.');
};

export const getSystemNotificationLogs = async (): Promise<SystemNotificationLogItem[]> => {
    const res = await fetch(`${BASE()}/system-notifications/logs`, {
        headers: authHeaders(),
    });
    const data = await parseJsonOrThrow(res, 'خطا در دریافت تاریخچه اطلاع‌رسانی‌ها.');
    return Array.isArray(data) ? data : [];
};

export const sendPersonalizedPriceList = async (payload: {
    usernames: string[];
    channels: NotificationChannelMode;
    customNote?: string;
    carNames?: string[];
}): Promise<{ success: boolean; sent: number; failed: number; noPhone: number; count: number }> => {
    const res = await fetch(`${BASE()}/system-notifications/send-price-list`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در ارسال لیست قیمت.');
};

export const sendPersonalizedInventoryList = async (payload: {
    usernames: string[];
    channels: NotificationChannelMode;
    customNote?: string;
}): Promise<{ success: boolean; sent: number; failed: number; noPhone: number; count: number }> => {
    const res = await fetch(`${BASE()}/system-notifications/send-inventory-list`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در ارسال لیست موجودی.');
};

export const triggerCallNotificationEvaluation = async (payload: {
    id?: string | number;
    phone?: string;
    cid?: string;
    destination?: string;
    direction?: string;
    callDuration?: number;
    status?: string;
}): Promise<{ ok: boolean; action: string; reason?: string; sent?: number }> => {
    const res = await fetch(`${BASE()}/system-notifications/process-call-event`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res, 'خطا در بررسی رویداد تماس.');
};

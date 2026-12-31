import { getApiBaseUrl, sha256Hex, shouldBlockOffline } from '../utils/runtimeConfig';
import { parseJsonResponse } from '../utils/safeJson';
import {
    fetchGetWithOfflineCache,
    getApiCacheEntry,
    loadCachedProfile,
    notifyOfflineCacheUsed,
    saveApiCacheEntry,
    saveCachedProfile,
    warmCatalogImagesCache,
} from '../utils/offlineCache';
import type { 
    Car, 
    CarSaleCondition, 
    User, 
    LeadMessage, 
    DealershipInfo, 
    CarPrice, 
    ScrapedCarPrice, 
    CarPriceSource, 
    CarPriceStats,
    ActiveLead,
    DeliveryProcess,
    DeliveryStatus,
    StaffUser,
    ApiSystemUser,
    Permission,
    UserRoleDefinition,
    PollApiResponseItem,
    ProcessedPollData,
    ZeroCarDelivery,
    CorrectiveAction,
    LeaveRequest,
    AnonymousFeedback,
    MeetingMinute,
    MyProfile,
    NotificationLog,
    MessageTemplate,
    AdCampaign,
    UsedCar,
    CarOrder,
    CustomerJournal,
    Announcement,
    OvertimeRequest,
    CrmCallLog,
    TelephonyCallLog,
    SalaryAdvanceRequest,
    CrmMeeting,
    AdvertisementReport,
    DivarPriceItem,
    DivarAdvDetail,
    CollaborationShowroom,
    CollaborationCar,
    OrderPartner,
    StorageItem,
    StockTransaction,
    CallScoreItem
} from '../types';


export type { StorageItem, StockTransaction };

const API_BASE_URL = getApiBaseUrl();

const handleResponse = async (
    response: Response,
    options?: { suppressAuthRedirect?: boolean }
) => {
    if (response.status === 401) {
        const hadToken = Boolean(sessionStorage.getItem('authToken') || localStorage.getItem('authToken'));
        if (!options?.suppressAuthRedirect && hadToken) {
            sessionStorage.removeItem('authToken');
            localStorage.removeItem('authToken');
            window.location.reload();
        }
        throw new Error('نشست شما منقضی شده است. لطفا دوباره وارد شوید.');
    }

    if (response.ok) {
        if (response.status === 204 || response.headers.get('content-length') === '0') {
            return null;
        }
        const text = await response.text();
        if (!text || !text.trim()) {
            return null;
        }
        try {
            return JSON.parse(text);
        } catch (e) {
            return text;
        }
    } else {
        let errorData;
        try {
            errorData = await response.json();
        } catch (e) {
            errorData = { message: `Request failed with status ${response.status}: ${response.statusText}` };
        }
        throw new Error(errorData.message || `Request failed with status ${response.status}`);
    }
};

const getAuthHeaders = (): HeadersInit => {
    const token = localStorage.getItem('authToken') || sessionStorage.getItem('authToken');
    const headers: HeadersInit = {
        'Content-Type': 'application/json',
    };
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
};

const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs = 30000): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetch(url, {
            ...options,
            signal: controller.signal
        });
        return response;
    } catch (e: any) {
        if (e.name === 'AbortError') {
            throw new Error('عدم دریافت پاسخ پس از ۳۰ ثانیه (تایم‌اوت)');
        }
        throw e;
    } finally {
        clearTimeout(timer);
    }
};

const ensureOnline = () => {
    if (shouldBlockOffline()) {
        throw new Error('این عملیات در حالت آفلاین امکان‌پذیر نیست.');
    }
};

// --- Auth ---

export const hashPassword = async (password: string): Promise<string> => {
    return sha256Hex(password);
};

// --- User Activity & Presence Tracking ---

export interface UserActivityEntry {
    lastLogin?: string;
    lastActivity?: string;
    lastActivityAction?: string;
    userAgent?: string;
}

const ACTIVITY_MAP_KEY = 'autolead_users_activity_map';

export const getAllUsersActivityMap = (): Record<string, UserActivityEntry> => {
    try {
        const raw = localStorage.getItem(ACTIVITY_MAP_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
};

/**
 * Specifically records a user login event.
 * Updates both lastLogin and lastActivity at login time.
 */
export const recordUserLogin = (username: string, userId?: number): void => {
    if (!username) return;
    try {
        const now = new Date().toISOString();
        const map = getAllUsersActivityMap();
        const key = username.trim().toLowerCase();
        const existing = map[key] || {};
        map[key] = {
            ...existing,
            lastLogin: now,
            lastActivity: now,
            lastActivityAction: 'ورود موفق به حساب کاربری',
            userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined
        };
        localStorage.setItem(ACTIVITY_MAP_KEY, JSON.stringify(map));
        localStorage.setItem('currentUsername', username.trim());
        sessionStorage.setItem('currentUsername', username.trim());
        
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('user-activity-updated', { 
                detail: { username: username.trim(), type: 'login', time: now } 
            }));
        }
    } catch (e) {
        console.warn('Could not record user login:', e);
    }
};

/**
 * Records user activity (such as dashboard interactions, route changes, or live 10-minute heartbeat).
 * CRITICAL: This NEVER modifies lastLogin. lastLogin is preserved strictly for authentication events.
 */
export const recordUserActivity = (action: string = 'فعالیت در سامانه', specificUsername?: string): void => {
    try {
        const username = specificUsername || localStorage.getItem('currentUsername') || sessionStorage.getItem('currentUsername');
        if (!username) return;
        const now = new Date().toISOString();
        const map = getAllUsersActivityMap();
        const key = username.trim().toLowerCase();
        const existing = map[key] || {};
        
        // Preserve existing lastLogin strictly
        map[key] = {
            ...existing,
            lastActivity: now,
            lastActivityAction: action,
        };
        localStorage.setItem(ACTIVITY_MAP_KEY, JSON.stringify(map));

        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('user-activity-updated', { 
                detail: { username: username.trim(), type: 'activity', action, time: now } 
            }));
        }
    } catch (e) {
        console.warn('Could not record user activity:', e);
    }
};

/**
 * Sends a periodic live heartbeat pulse (every 10 minutes) when the app is open and active.
 */
export const sendLiveHeartbeatPulse = (customAction: string = 'پالس زنده فعالیت (هر ۱۰ دقیقه)'): void => {
    recordUserActivity(customAction);
};

export const getUserActivityInfo = (username: string): UserActivityEntry | undefined => {
    if (!username) return undefined;
    const map = getAllUsersActivityMap();
    return map[username.trim().toLowerCase()];
};

export const formatJalaliDateTime = (dateStr?: string | null): string => {
    if (!dateStr) return '-';
    try {
        const cleaned = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T');
        const d = new Date(cleaned);
        if (isNaN(d.getTime())) return dateStr;
        return new Intl.DateTimeFormat('fa-IR', {
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        }).format(d);
    } catch {
        return dateStr;
    }
};

export const formatJalaliDateOnly = (dateStr?: string | null): string => {
    if (!dateStr) return '-';
    try {
        const cleaned = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T');
        const d = new Date(cleaned);
        if (isNaN(d.getTime())) return dateStr;
        return new Intl.DateTimeFormat('fa-IR', {
            year: 'numeric',
            month: 'numeric',
            day: 'numeric'
        }).format(d);
    } catch {
        return dateStr;
    }
};

export const getRelativeTimeAgo = (dateStr?: string | null): string => {
    if (!dateStr) return 'نامشخص';
    try {
        const cleaned = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T');
        const d = new Date(cleaned);
        if (isNaN(d.getTime())) return dateStr;
        const now = Date.now();
        const diffMs = now - d.getTime();
        if (diffMs < 0) return 'هم‌اکنون';
        
        const diffSecs = Math.floor(diffMs / 1000);
        const diffMins = Math.floor(diffSecs / 60);
        const diffHours = Math.floor(diffMins / 60);
        const diffDays = Math.floor(diffHours / 24);

        if (diffMins < 1) return 'هم‌اکنون';
        if (diffMins < 60) return `${diffMins.toLocaleString('fa-IR')} دقیقه پیش`;
        if (diffHours < 24) return `${diffHours.toLocaleString('fa-IR')} ساعت پیش`;
        if (diffDays === 1) return 'دیروز';
        if (diffDays < 30) return `${diffDays.toLocaleString('fa-IR')} روز پیش`;
        const diffMonths = Math.floor(diffDays / 30);
        if (diffMonths < 12) return `${diffMonths.toLocaleString('fa-IR')} ماه پیش`;
        return `${Math.floor(diffMonths / 12).toLocaleString('fa-IR')} سال پیش`;
    } catch {
        return dateStr;
    }
};

export type UserOnlineStatus = 'online' | 'recent' | 'offline';

export const getUserPresenceStatus = (lastActivityIso?: string | null): {
    status: UserOnlineStatus;
    label: string;
    colorClass: string;
    dotClass: string;
} => {
    if (!lastActivityIso) {
        return {
            status: 'offline',
            label: 'آفلاین',
            colorClass: 'bg-slate-100 text-slate-600 dark:bg-slate-700/60 dark:text-slate-400',
            dotClass: 'bg-slate-400'
        };
    }

    try {
        const cleaned = lastActivityIso.includes('T') ? lastActivityIso : lastActivityIso.replace(' ', 'T');
        const d = new Date(cleaned);
        if (isNaN(d.getTime())) {
            return {
                status: 'offline',
                label: 'آفلاین',
                colorClass: 'bg-slate-100 text-slate-600 dark:bg-slate-700/60 dark:text-slate-400',
                dotClass: 'bg-slate-400'
            };
        }

        const diffMinutes = (Date.now() - d.getTime()) / (1000 * 60);

        if (diffMinutes <= 12) {
            return {
                status: 'online',
                label: 'هم‌اکنون آنلاین',
                colorClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60',
                dotClass: 'bg-emerald-500 animate-pulse'
            };
        } else if (diffMinutes <= 60) {
            return {
                status: 'recent',
                label: 'اخیراً فعال',
                colorClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60',
                dotClass: 'bg-amber-500'
            };
        } else {
            return {
                status: 'offline',
                label: 'آفلاین',
                colorClass: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700',
                dotClass: 'bg-slate-400'
            };
        }
    } catch {
        return {
            status: 'offline',
            label: 'آفلاین',
            colorClass: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
            dotClass: 'bg-slate-400'
        };
    }
};

export const login = async (username: string, password: string): Promise<{ token: string; id: number }> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/auth`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username, password }),
    });

    if (response.ok) {
        const data = await parseJsonResponse(response, 'ورود به سیستم');
        let result: { token: string; id: number } | null = null;
        if (Array.isArray(data) && data.length > 0) {
            result = data[0];
        } else if (data && typeof data === 'object' && !Array.isArray(data) && data.token && data.id) {
            result = data;
        }
        if (result) {
            recordUserLogin(username, result.id);
            recordUserActivity('ورود به سیستم', username);
            return result;
        }
        throw new Error('فرمت پاسخ ورود نامعتبر است.');
    } else {
        let errorData;
        try {
            errorData = await response.json();
        } catch (e) {
            errorData = { message: 'نام کاربری یا رمز عبور اشتباه است.' };
        }
        throw new Error(errorData.message || errorData.error || `خطا در ورود: ${response.status}`);
    }
};

export const createUserAccount = async (username: string, password: string): Promise<void> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/auth/new`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ username, password }),
    });

    if (response.ok) {
        return;
    } else {
        let errorData;
        try {
            errorData = await response.json();
        } catch (e) {
            errorData = { message: 'ایجاد کاربر با خطا مواجه شد. شاید این نام کاربری قبلا استفاده شده باشد.' };
        }
        throw new Error(errorData.message || `خطا در ایجاد کاربر: ${response.status}`);
    }
};

export const syncPasswordChangeToWebhook = async (username: string, passwordHash: string): Promise<void> => {
    ensureOnline();
    const cleanUsername = (username || '').trim();
    const response = await fetch(`${API_BASE_URL}/auth/user/chng`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ username: cleanUsername, password: passwordHash }),
    });

    if (response.ok) {
        return;
    } else {
        let errorData;
        try {
            errorData = await response.json();
        } catch (e) {
            errorData = { message: 'خطا در ارتباط با وب‌هوک تغییر رمز عبور.' };
        }
        throw new Error(errorData.message || `خطا در تغییر رمز عبور: ${response.status}`);
    }
};

/**
 * Verifies a user's current password WITHOUT calling handleResponse (so a 401 does NOT reload the page or log the user out).
 */
export const verifyUserPasswordRaw = async (username: string, passwordHash: string): Promise<boolean> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/auth`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username, password: passwordHash }),
    });
    if (!response.ok) {
        return false;
    }
    try {
        const data = await response.json();
        if (Array.isArray(data)) return data.length > 0 && Boolean(data[0]?.token || data[0]?.id);
        return Boolean(data && typeof data === 'object' && (data.token || data.id));
    } catch {
        return true;
    }
};

/**
 * Sets a new password for any user via the official backend change-password endpoint:
 * PUT /auth/user/chng with body { username, password }
 */
export const setUserPasswordByAdmin = async (
    _userId: number | undefined,
    username: string,
    newPasswordHash: string
): Promise<{ ok: true; updatedVia: string[] }> => {
    ensureOnline();
    const cleanUsername = (username || '').trim();
    if (!cleanUsername) {
        throw new Error('نام کاربری برای تغییر رمز عبور الزامی است.');
    }
    if (!newPasswordHash) {
        throw new Error('هش رمز عبور جدید نامعتبر است.');
    }

    const res = await fetch(`${API_BASE_URL}/auth/user/chng`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ username: cleanUsername, password: newPasswordHash }),
    });

    if (!res.ok) {
        let serverMsg = '';
        try {
            const data = await res.json();
            if (data && typeof data === 'object') {
                serverMsg = data.message || data.error || '';
            }
        } catch {
            // ignore non-JSON error body
        }
        throw new Error(serverMsg || `ثبت رمز عبور جدید روی سرور انجام نشد (کد ${res.status}).`);
    }

    // Check if the webhook returned an explicit failure flag inside a 200 JSON response
    try {
        const text = await res.text();
        if (text) {
            const data = JSON.parse(text);
            const payload = Array.isArray(data) ? data[0] : data;
            if (payload && typeof payload === 'object' && payload.success === false) {
                throw new Error(payload.message || payload.error || 'تغییر رمز عبور توسط سرور رد شد.');
            }
        }
    } catch (e: any) {
        if (e instanceof Error && e.message && !e.message.includes('JSON')) {
            throw e;
        }
        // Empty or non-JSON 200 response means success
    }

    return { ok: true, updatedVia: ['auth/user/chng'] };
};

// --- Forgot Password Reset Requests (Dual Server + Permissions API + Local Fallback) ---

export interface PasswordResetRequest {
    id: string;
    apiId?: number;
    username: string;
    fullName?: string;
    contactInfo?: string;
    reason?: string;
    status: 'PENDING' | 'RESOLVED' | 'REJECTED';
    requestedAt: string;
    resolvedAt?: string;
    resolvedBy?: string;
    adminNote?: string;
    trackingCode: string;
    hasRegisteredPhone?: boolean | number;
    adminNotifiedBale?: boolean | number;
}

const PWD_RESET_LOCAL_KEY = 'autolead_password_reset_requests_v1';

const getLocalPasswordResetRequests = (): PasswordResetRequest[] => {
    if (typeof window === 'undefined') return [];
    try {
        const raw = localStorage.getItem(PWD_RESET_LOCAL_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const saveLocalPasswordResetRequests = (list: PasswordResetRequest[]) => {
    if (typeof window === 'undefined') return;
    try {
        localStorage.setItem(PWD_RESET_LOCAL_KEY, JSON.stringify(list));
    } catch {
        // ignore quota
    }
};

const getLocalServerApiUrl = (path: string) => {
    if (typeof window === 'undefined') return path;
    return `${window.location.origin}${path}`;
};

export const submitPasswordResetRequest = async (input: {
    username: string;
    fullName?: string;
    contactInfo?: string;
    reason?: string;
}): Promise<PasswordResetRequest> => {
    const cleanUsername = input.username.trim();
    if (!cleanUsername) {
        throw new Error('لطفاً نام کاربری خود را وارد کنید.');
    }

    const requestObj: PasswordResetRequest = {
        id: `pwd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        username: cleanUsername,
        fullName: input.fullName?.trim() || undefined,
        contactInfo: input.contactInfo?.trim() || undefined,
        reason: input.reason?.trim() || undefined,
        status: 'PENDING',
        requestedAt: new Date().toISOString(),
        trackingCode: `PR-${String(Date.now()).slice(-6)}`
    };

    // 1. Always save locally as immediate fallback
    const localList = getLocalPasswordResetRequests();
    saveLocalPasswordResetRequests([requestObj, ...localList]);

    // 2. Save to standalone intranet Express server (persists to DATA_DIR, works unauthenticated)
    try {
        const res = await fetch(getLocalServerApiUrl('/api/password-reset-requests'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestObj)
        });
        if (res.ok) {
            const saved = await res.json();
            if (saved?.id) requestObj.id = saved.id;
            if (saved?.trackingCode) requestObj.trackingCode = saved.trackingCode;
        }
    } catch {
        // Static hosting or dev proxy might not have endpoint
    }

    // 3. Also attempt external forgot-password webhook if available
    try {
        await fetch(`${API_BASE_URL}/auth/forgot-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestObj)
        });
    } catch {
        // Optional endpoint
    }

    // 4. Also attempt storing via Permissions endpoint with __PWD_RESET__: prefix (raw fetch, never triggers 401 reload)
    try {
        await fetch(`${API_BASE_URL}/Permissions`, {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify({
                username: `__PWD_RESET__:${requestObj.id}`,
                isPasswordResetRequest: true,
                requestId: requestObj.id,
                targetUsername: requestObj.username,
                fullName: requestObj.fullName || '',
                contactInfo: requestObj.contactInfo || '',
                reason: requestObj.reason || '',
                status: 'PENDING',
                trackingCode: requestObj.trackingCode,
                requestedAt: requestObj.requestedAt
            })
        });
    } catch {
        // Unauthenticated users may not have access to /Permissions
    }

    return requestObj;
};

export interface ForgotPasswordResponse {
    success: boolean;
    mode: 'OTP_SENT' | 'ADMIN_NOTIFIED' | 'REQUEST_ACCEPTED';
    username?: string;
    channel?: string;
    maskedPhone?: string;
    expiresInSeconds?: number;
    trackingCode?: string;
    adminNotifiedBale?: boolean;
    message: string;
}

export const requestForgotPassword = async (payload: {
    username: string;
    fullName?: string;
    contactInfo?: string;
    reason?: string;
    channel?: 'bale' | 'sms' | 'both';
}): Promise<ForgotPasswordResponse> => {
    ensureOnline();
    const res = await fetch(`${API_BASE_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && data?.mode !== 'ADMIN_NOTIFIED') {
        throw new Error(data?.message || `خطا در درخواست بازیابی رمز عبور (کد ${res.status}).`);
    }
    return {
        success: Boolean(data?.success),
        mode: data?.mode || 'REQUEST_ACCEPTED',
        username: data?.username || payload.username,
        channel: data?.channel,
        maskedPhone: data?.maskedPhone,
        expiresInSeconds: data?.expiresInSeconds,
        trackingCode: data?.trackingCode,
        adminNotifiedBale: Boolean(data?.adminNotifiedBale),
        message: data?.message || 'درخواست بازیابی ثبت شد.',
    };
};

export const verifyForgotPasswordOtp = async (payload: {
    username: string;
    otp: string;
    newPassword: string;
}): Promise<{ success: boolean; message: string }> => {
    ensureOnline();
    const res = await fetch(`${API_BASE_URL}/auth/forgot-password/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(data?.message || 'تایید کد بازیابی ناموفق بود.');
    }
    return {
        success: true,
        message: data?.message || 'رمز عبور با موفقیت تغییر یافت.',
    };
};

export const getPasswordResetRequests = async (): Promise<PasswordResetRequest[]> => {
    const mergedMap = new Map<string, PasswordResetRequest>();

    // Primary authoritative MySQL DB endpoint
    try {
        const res = await fetch(`${API_BASE_URL}/auth/password-reset-requests`, {
            method: 'GET',
            headers: getAuthHeaders(),
        });
        if (res.ok) {
            const dbItems = await res.json();
            if (Array.isArray(dbItems)) {
                for (const item of dbItems) {
                    if (item?.id) mergedMap.set(String(item.id), item);
                }
            }
        }
    } catch {
        // ignore if unreachable
    }

    // Local fallback
    for (const item of getLocalPasswordResetRequests()) {
        if (item?.id && !mergedMap.has(item.id)) mergedMap.set(item.id, item);
    }

    // Standalone intranet Express server
    try {
        const res = await fetch(getLocalServerApiUrl('/api/password-reset-requests'), {
            method: 'GET',
            headers: { 'Accept': 'application/json' }
        });
        if (res.ok) {
            const serverItems = await res.json();
            if (Array.isArray(serverItems)) {
                for (const item of serverItems) {
                    if (item?.id) mergedMap.set(item.id, item);
                }
            }
        }
    } catch {
        // ignore if not available
    }

    // Permissions API __PWD_RESET__: records
    try {
        const allPerms = await permissionsService.getAll().catch(() => []);
        if (Array.isArray(allPerms)) {
            for (const p of allPerms) {
                if (
                    p &&
                    (p.isPasswordResetRequest === true ||
                        p.isPasswordResetRequest === 1 ||
                        (typeof p.username === 'string' && p.username.startsWith('__PWD_RESET__:')))
                ) {
                    const id = String(
                        p.requestId ||
                            (typeof p.username === 'string' ? p.username.replace('__PWD_RESET__:', '') : p.id)
                    );
                    if (!id) continue;
                    const existing = mergedMap.get(id);
                    const status = (p.status || existing?.status || 'PENDING') as PasswordResetRequest['status'];
                    mergedMap.set(id, {
                        id,
                        apiId: p.id,
                        username: p.targetUsername || existing?.username || 'نامشخص',
                        fullName: p.fullName || existing?.fullName,
                        contactInfo: p.contactInfo || existing?.contactInfo,
                        reason: p.reason || existing?.reason,
                        status: existing?.status === 'RESOLVED' ? 'RESOLVED' : status,
                        requestedAt: p.requestedAt || existing?.requestedAt || new Date().toISOString(),
                        resolvedAt: p.resolvedAt || existing?.resolvedAt,
                        resolvedBy: p.resolvedBy || existing?.resolvedBy,
                        adminNote: p.adminNote || existing?.adminNote,
                        trackingCode: p.trackingCode || existing?.trackingCode || `PR-${id.slice(-6)}`
                    });
                }
            }
        }
    } catch {
        // ignore
    }

    return Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime()
    );
};

export const resolvePasswordResetRequest = async (
    requestId: string,
    resolvedBy: string,
    adminNote?: string,
    apiId?: number
): Promise<void> => {
    const resolvedAt = new Date().toISOString();

    // Update local cache
    const localList = getLocalPasswordResetRequests().map((item) =>
        item.id === requestId
            ? { ...item, status: 'RESOLVED' as const, resolvedAt, resolvedBy, adminNote }
            : item
    );
    saveLocalPasswordResetRequests(localList);

    // Update authoritative MySQL DB endpoint
    try {
        await fetch(`${API_BASE_URL}/auth/password-reset-requests/${encodeURIComponent(requestId)}`, {
            method: 'PATCH',
            headers: getAuthHeaders(),
            body: JSON.stringify({ status: 'RESOLVED', resolvedAt, resolvedBy, adminNote })
        });
    } catch {
        // ignore
    }

    // Update standalone server
    try {
        await fetch(getLocalServerApiUrl(`/api/password-reset-requests/${encodeURIComponent(requestId)}`), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'RESOLVED', resolvedAt, resolvedBy, adminNote })
        });
    } catch {
        // ignore
    }

    // Update Permissions API record if present
    try {
        if (apiId) {
            await permissionsService.update({
                id: apiId,
                status: 'RESOLVED',
                resolvedAt,
                resolvedBy,
                adminNote
            });
        } else {
            const allPerms = await permissionsService.getAll().catch(() => []);
            const found = Array.isArray(allPerms)
                ? allPerms.find(
                      (p: any) =>
                          p &&
                          (p.requestId === requestId || p.username === `__PWD_RESET__:${requestId}`)
                  )
                : null;
            if (found?.id) {
                await permissionsService.update({
                    ...found,
                    status: 'RESOLVED',
                    resolvedAt,
                    resolvedBy,
                    adminNote
                });
            }
        }
    } catch {
        // ignore
    }
};

export const deletePasswordResetRequest = async (requestId: string, apiId?: number): Promise<void> => {
    const localList = getLocalPasswordResetRequests().filter((item) => item.id !== requestId);
    saveLocalPasswordResetRequests(localList);

    try {
        await fetch(`${API_BASE_URL}/auth/password-reset-requests/${encodeURIComponent(requestId)}`, {
            method: 'DELETE',
            headers: getAuthHeaders()
        });
    } catch {
        // ignore
    }

    try {
        await fetch(getLocalServerApiUrl(`/api/password-reset-requests/${encodeURIComponent(requestId)}`), {
            method: 'DELETE'
        });
    } catch {
        // ignore
    }

    try {
        if (apiId) {
            await permissionsService.delete(apiId);
        } else {
            const allPerms = await permissionsService.getAll().catch(() => []);
            const found = Array.isArray(allPerms)
                ? allPerms.find(
                      (p: any) =>
                          p &&
                          (p.requestId === requestId || p.username === `__PWD_RESET__:${requestId}`)
                  )
                : null;
            if (found?.id) {
                await permissionsService.delete(found.id);
            }
        }
    } catch {
        // ignore
    }
};

// --- Staff Management ---

let cachedStaffUsers: StaffUser[] = [];
export const setCachedStaffUsers = (users: StaffUser[]) => {
    cachedStaffUsers = users;
};
export const getCachedStaffUsers = (): StaffUser[] => {
    return cachedStaffUsers;
};

const USER_MGMT_URL = `${API_BASE_URL}/auth/user`;

// --- Permissions Response Normalization Helpers ---

const isTruthyFlag = (val: unknown): boolean =>
    val === true || val === 1 || val === '1' || val === 'true';

/**
 * Parses the `permissions` field returned by GET /Permissions, which may be:
 * - an actual Permission[] array (e.g. seeded records like __ROLE__:viewer),
 * - a JSON-encoded string (e.g. "[{\"module\":\"users\",\"actions\":[\"view\"]}]" or "[]"),
 * - a double-encoded JSON string, or
 * - null / undefined / invalid.
 */
export const parsePermissionsField = (raw: unknown): Permission[] => {
    let parsed: unknown = raw;
    for (let depth = 0; depth < 2 && typeof parsed === 'string'; depth++) {
        const trimmed = parsed.trim();
        if (!trimmed || trimmed === 'null' || trimmed === 'undefined') {
            return [];
        }
        try {
            parsed = JSON.parse(trimmed);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(parsed)) {
        return [];
    }
    return parsed
        .filter((item): item is Record<string, any> => Boolean(item && typeof item === 'object' && typeof item.module === 'string'))
        .map((item) => {
            let actions: unknown = item.actions;
            if (typeof actions === 'string') {
                try {
                    actions = JSON.parse(actions);
                } catch {
                    actions = [];
                }
            }
            return {
                module: item.module as Permission['module'],
                actions: Array.isArray(actions) ? actions.filter((a): a is Permission['actions'][number] => typeof a === 'string') : [],
            };
        });
};

const isPasswordResetRecord = (item: any): boolean =>
    Boolean(
        item &&
            typeof item === 'object' &&
            (isTruthyFlag(item.isPasswordResetRequest) ||
                (typeof item.username === 'string' && item.username.startsWith('__PWD_RESET__:')))
    );

const isRoleDefinitionRecord = (item: any): boolean => {
    if (!item || typeof item !== 'object' || isPasswordResetRecord(item)) return false;
    return (
        isTruthyFlag(item.isRoleDefinition) ||
        isTruthyFlag(item.role_def) ||
        (typeof item.username === 'string' && item.username.startsWith('__ROLE__:')) ||
        (typeof item.roleId === 'string' && item.roleId.startsWith('custom-'))
    );
};

const parseNumericLevel = (raw: unknown): number | undefined => {
    if (raw === null || raw === undefined || raw === '') return undefined;
    const num = Number(raw);
    return Number.isFinite(num) ? num : undefined;
};

export const getStaffUsers = async (): Promise<StaffUser[]> => {
    try {
        // Fetch users and permissions. We handle permissions failure gracefully.
        const usersPromise = (async () => {
            const response = await fetch(`${API_BASE_URL}/auth/userslist`, { headers: getAuthHeaders() });
            return handleResponse(response);
        })();

        const permissionsPromise = permissionsService.getAll().catch(() => []); // Return empty array on failure

        const [apiUsers, allPermissions] = await Promise.all([usersPromise, permissionsPromise]);
        
        let usersArray: ApiSystemUser[] = [];
        if (Array.isArray(apiUsers)) {
            usersArray = apiUsers;
        } else if (apiUsers && typeof apiUsers === 'object') {
            // Handle single object response
            usersArray = [apiUsers as ApiSystemUser];
        } else {
            console.error("Expected an array of users from API, but got:", apiUsers);
            return [];
        }

    const permRows = Array.isArray(allPermissions) ? allPermissions : [];
    const activityMap = getAllUsersActivityMap();

    const staffList: StaffUser[] = usersArray.map(user => {
        const isAdmin = user.isAdmin === 1;
        const usernameKey = (user.username || '').trim().toLowerCase();
        const activity = activityMap[usernameKey];
        
        // Find permission record for this user (case-insensitive, excluding role definitions & reset requests)
        const permRecord = permRows.find((p: any) => 
            p &&
            typeof p.username === 'string' &&
            p.username.trim().toLowerCase() === usernameKey &&
            !isRoleDefinitionRecord(p) &&
            !isPasswordResetRecord(p)
        );

        const parsedLevel = parseNumericLevel(permRecord?.level);
        const userLevel = parsedLevel !== undefined ? parsedLevel : (isAdmin ? 10 : (user.permission_level === 0 ? 10 : 4));
        const isFullAccess = isAdmin || userLevel >= 10;
        const roleTitle = (permRecord?.roleTitle && String(permRecord.roleTitle).trim()) || (isFullAccess ? 'مدیریت (دسترسی کامل)' : 'کارشناس فروش');
        const roleId = (permRecord?.roleId && String(permRecord.roleId).trim()) || (isFullAccess ? 'management' : 'sales-expert');
        
        // Parse permissions strictly into Permission[] (backend stores arrays as JSON strings in MySQL)
        const permissions = isFullAccess ? [] : parsePermissionsField(permRecord?.permissions);
        
        const registerTime = user.register_time || user.last_update || new Date().toISOString();
        const lastLogin = activity?.lastLogin || user.last_login || user.last_update || user.register_time;
        const lastActivity = activity?.lastActivity || user.last_activity || user.last_update || lastLogin;
        const lastActivityAction = activity?.lastActivityAction || (activity?.lastActivity ? 'فعالیت در سیستم' : 'حضور در سامانه');

        return {
            id: user.id,
            username: user.username,
            fullName: user.full_name || user.username,
            full_name: user.full_name || user.username,
            role: isAdmin ? 'ADMIN' : 'STAFF',
            roleTitle: roleTitle,
            roleId: roleId,
            userLevel: userLevel,
            permission_level: user.permission_level !== undefined ? user.permission_level : (userLevel >= 10 ? 0 : 1),
            permissions: permissions,
            registerTime: registerTime,
            register_time: registerTime,
            createdAt: registerTime,
            lastLogin: lastLogin,
            last_login: lastLogin,
            lastActivity: lastActivity,
            last_activity: lastActivity,
            lastActivityAction: lastActivityAction,
            mobile: user.mobile || null,
            email: user.email || null,
            isActive: true 
        };
    });

    cachedStaffUsers = staffList;
    saveApiCacheEntry('__staff_users__', staffList).catch(() => {});
    return staffList;
    } catch (error) {
        const cached = await getApiCacheEntry<StaffUser[]>('__staff_users__');
        if (cached && Array.isArray(cached.data)) {
            notifyOfflineCacheUsed('__staff_users__', cached.updatedAtMs);
            cachedStaffUsers = cached.data;
            return cached.data;
        }
        if (cachedStaffUsers.length > 0) {
            return cachedStaffUsers;
        }
        throw error;
    }
};

const addApiUser = async (payload: any): Promise<ApiSystemUser> => {
    const response = await fetch(USER_MGMT_URL, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
    });
    const data = await handleResponse(response);
    if (Array.isArray(data) && data.length > 0) return data[0];
    if (data && typeof data === 'object' && 'id' in data) return data;
    throw new Error('Could not retrieve created user from API response.');
};

const updateApiUser = async (payload: any) => {
    const response = await fetch(USER_MGMT_URL, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
    });
    return handleResponse(response);
};

const deleteApiUser = async (id: number) => {
    const response = await fetch(USER_MGMT_URL, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        body: JSON.stringify({ id })
    });
    return handleResponse(response);
};

// Strictly separated Admin user operations so editing one NEVER affects the others.
export const updateUserProfileOnly = async (
    userId: number,
    profile: {
        full_name?: string | null;
        mobile?: string | null;
        email?: string | null;
        birth_date?: string | null;
        mbti?: string | null;
        description?: string | null;
        whatsapp_apikey?: string | null;
    }
): Promise<any> => {
    ensureOnline();
    const res = await fetch(`${API_BASE_URL}/auth/user/${encodeURIComponent(String(userId))}/profile`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
            id: userId,
            full_name: profile.full_name ?? null,
            mobile: profile.mobile ?? null,
            email: profile.email ?? null,
            birth_date: profile.birth_date ?? null,
            mbti: profile.mbti ?? null,
            description: profile.description ?? null,
            whatsapp_apikey: profile.whatsapp_apikey ?? null,
        }),
    });
    return handleResponse(res);
};

export const updateUserPermissionsOnly = async (
    userId: number,
    payload: {
        roleId: string;
        roleTitle: string;
        roleCode?: string;
        userLevel: number;
        permissions: any[];
    }
): Promise<any> => {
    ensureOnline();
    const res = await fetch(`${API_BASE_URL}/auth/user/${encodeURIComponent(String(userId))}/permissions`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
            id: userId,
            roleId: payload.roleId,
            roleTitle: payload.roleTitle,
            roleCode: payload.roleCode,
            userLevel: payload.userLevel,
            permissions: payload.userLevel >= 10 ? [] : payload.permissions,
        }),
    });
    return handleResponse(res);
};

export const updateUserPasswordOnly = async (
    userId: number,
    newPasswordOrHash: string
): Promise<any> => {
    ensureOnline();
    const res = await fetch(`${API_BASE_URL}/auth/user/${encodeURIComponent(String(userId))}/password`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ id: userId, password: newPasswordOrHash }),
    });
    return handleResponse(res);
};

export const saveStaffUser = async (user: Omit<Partial<StaffUser & MyProfile>, 'id'> & { id?: number | string }): Promise<ApiSystemUser | void> => {
    ensureOnline();
    
    const fullNameValue = (user.fullName || user.full_name || '').trim();
    const usernameValue = (user.username || '').trim();

    // Prepare a comprehensive payload for the API
    const apiPayload: any = {
        // Core fields
        username: usernameValue,
        full_name: fullNameValue,
        isAdmin: user.role === 'ADMIN' ? 1 : 0,
        permission_level: user.role === 'ADMIN' ? 0 : 1,
        
        // Profile fields
        mobile: user.mobile ?? null,
        email: user.email ?? null,
        birth_date: user.birth_date ?? null,
        mbti: user.mbti ?? null,
        description: user.description ?? null,
        whatsapp_apikey: user.whatsapp_apikey ?? null,
    };

    if (user.password) {
        apiPayload.password = user.password;
    }

    let createdUser: ApiSystemUser | undefined;
    if (typeof user.id === 'number') {
        // This is an update.
        apiPayload.id = user.id;

        // 1. Update profile via MyProfile endpoint (standard profile endpoint)
        let profileSaved = false;
        try {
            await updateUserProfileAsAdmin(user.id, {
                full_name: fullNameValue,
                mobile: user.mobile ?? null,
                email: user.email ?? null,
                birth_date: user.birth_date ?? null,
                mbti: user.mbti ?? null,
                description: user.description ?? null,
                whatsapp_apikey: user.whatsapp_apikey ?? null,
                isAdmin: (user.role === 'ADMIN' ? 1 : 0) as (0 | 1),
                permission_level: user.role === 'ADMIN' ? 0 : 1,
                username: usernameValue
            });
            profileSaved = true;
        } catch (profileError) {
            console.warn("MyProfile update warning:", profileError);
        }

        // 2. Also attempt update via auth/user endpoint
        try {
            await updateApiUser(apiPayload);
            profileSaved = true;
        } catch (authError) {
            console.warn("auth/user update warning:", authError);
            if (!profileSaved) {
                // If both failed, try one more fallback via PUT /auth
                try {
                    const fallbackPayload: any = {
                        id: user.id,
                        username: usernameValue,
                        full_name: fullNameValue
                    };
                    const resp = await fetch(`${API_BASE_URL}/auth`, {
                        method: 'PUT',
                        headers: getAuthHeaders(),
                        body: JSON.stringify(fallbackPayload)
                    });
                    if (resp.ok) {
                        profileSaved = true;
                    }
                } catch (fallbackErr) {
                    console.warn("auth fallback warning:", fallbackErr);
                }
            }
        }
    } else {
        // This is a create.
        try {
            createdUser = await addApiUser(apiPayload);
        } catch (addError) {
            console.warn("addApiUser warning, attempting createUserAccount fallback:", addError);
            if (usernameValue && user.password) {
                await createUserAccount(usernameValue, user.password);
            } else {
                throw addError;
            }
        }
    }

    // Sync password to backend if password is set or changed (do NOT silently swallow errors!)
    if (user.password && usernameValue) {
        const numericId = createdUser?.id ?? (typeof user.id === 'number' ? user.id : undefined);
        await setUserPasswordByAdmin(numericId, usernameValue, user.password);
    }
    
    // The permissions & role assignment logic via Permissions API endpoint
    const usernameForPerms = createdUser ? createdUser.username : usernameValue;
    if (usernameForPerms) {
        try {
            const allPermissions = await permissionsService.getAll();
            const permRows = Array.isArray(allPermissions) ? allPermissions : [];
            const targetKey = usernameForPerms.trim().toLowerCase();
            const existingRecord = permRows.find((p: any) => 
                p &&
                typeof p.username === 'string' &&
                p.username.trim().toLowerCase() === targetKey &&
                !isRoleDefinitionRecord(p) &&
                !isPasswordResetRecord(p)
            );

            const userRoleTitle = user.roleTitle || (user.role === 'ADMIN' ? 'مدیریت (دسترسی کامل)' : 'کارشناس فروش');
            const userRoleId = user.roleId || (user.role === 'ADMIN' ? 'management' : 'sales-expert');
            const userLevel = user.userLevel !== undefined ? Number(user.userLevel) : (user.role === 'ADMIN' ? 10 : 4);
            const permList = (user.role === 'ADMIN' || userLevel >= 10) ? [] : parsePermissionsField(user.permissions);

            const permPayload = {
                username: usernameForPerms,
                roleId: userRoleId,
                roleTitle: userRoleTitle,
                roleCode: userLevel >= 10 ? (userRoleId === 'software-author' ? 'SOFTWARE_AUTHOR' : 'MANAGEMENT') : userRoleId.toUpperCase().replace(/-/g, '_'),
                level: userLevel,
                isSystem: 0,
                isRoleDefinition: 0,
                permissions: permList,
                updatedAt: new Date().toISOString()
            };

            if (existingRecord && existingRecord.id) {
                await permissionsService.update({
                    ...permPayload,
                    id: existingRecord.id
                });
            } else {
                await permissionsService.create(permPayload);
            }
        } catch (permError) {
            console.warn("Permissions update warning:", permError);
        }
    }
    
    if (createdUser) {
        return createdUser;
    }
};

export const deleteStaffUser = async (id: number, username: string): Promise<void> => {
    ensureOnline();
    
    // Server-side deletion of user
    await deleteApiUser(id);

    // Delete permissions record
    try {
        const allPermissions = await permissionsService.getAll();
        const existingRecord = (allPermissions as any[]).find((p: any) => 
            p &&
            p.username === username &&
            !p.isRoleDefinition &&
            !p.isPasswordResetRequest &&
            !String(p.username).startsWith('__ROLE__:') &&
            !String(p.username).startsWith('__PWD_RESET__:')
        );
        if (existingRecord && existingRecord.id) {
            await permissionsService.delete(existingRecord.id);
        }
    } catch (e) {
        console.warn("Permission deletion warning:", e);
    }
};


// --- Car Sale Conditions & Datetime Helpers ---

/**
 * Formats any Date, timestamp, ISO string, or date string to standard MySQL DATETIME format (YYYY-MM-DD HH:MM:SS)
 * Completely removes ISO 'T', 'Z', milliseconds, and timezone offsets so MySQL DATETIME / TIMESTAMP columns accept it without error.
 * Example output: '2026-09-06 10:39:29'
 */
export const toMySQLDateTime = (input?: Date | string | number | null): string => {
    const pad = (n: number) => String(n).padStart(2, '0');
    const formatToSqlString = (d: Date): string => {
        const year = d.getFullYear();
        const month = pad(d.getMonth() + 1);
        const day = pad(d.getDate());
        const hours = pad(d.getHours());
        const minutes = pad(d.getMinutes());
        const seconds = pad(d.getSeconds());
        return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
    };

    if (!input) {
        return formatToSqlString(new Date());
    }

    if (input instanceof Date) {
        return isNaN(input.getTime()) ? formatToSqlString(new Date()) : formatToSqlString(input);
    }

    if (typeof input === 'number') {
        const d = new Date(input);
        return isNaN(d.getTime()) ? formatToSqlString(new Date()) : formatToSqlString(d);
    }

    if (typeof input === 'string') {
        const trimmed = input.trim();
        if (!trimmed || trimmed === 'null' || trimmed === 'undefined' || trimmed.startsWith('0000')) {
            return formatToSqlString(new Date());
        }

        // If already in standard MySQL format: YYYY-MM-DD HH:MM:SS
        if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
            return trimmed;
        }

        // If Date only: YYYY-MM-DD
        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
            return `${trimmed} 00:00:00`;
        }

        // Try standard Date parsing (handles ISO 8601 strings with Z or offsets properly)
        const d = new Date(trimmed);
        if (!isNaN(d.getTime())) {
            return formatToSqlString(d);
        }

        // Fallback regex matching YYYY-MM-DD and HH:MM:SS
        const match = trimmed.match(/(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?/);
        if (match) {
            const [_, y, m, day, h, min, s = '00'] = match;
            return `${y}-${m}-${day} ${h}:${min}:${s.padStart(2, '0')}`;
        }
    }

    return formatToSqlString(new Date());
};

export const isValidDateString = (d: any): boolean => {
    if (!d) return false;
    const s = String(d).trim();
    if (!s || s === 'null' || s === 'undefined' || s === '0' || s === '0000-00-00' || s === '0000-00-00 00:00:00' || s.startsWith('0000')) {
        return false;
    }
    return true;
};

export const parseAndFormatPersianDateTime = (rawDate: any): string => {
    if (!rawDate) return '';
    try {
        const str = String(rawDate).trim();
        if (!str || str === 'null' || str === 'undefined' || str.startsWith('0000')) return '';

        // If string already contains Persian year (14xx or 13xx or ۱۴xx)
        if (str.startsWith('14') || str.startsWith('13') || str.startsWith('۱۴') || str.startsWith('۱۳')) {
            return str;
        }

        // Standard regex for ISO or SQL timestamp: YYYY-MM-DD HH:MM:SS or YYYY-MM-DDTHH:MM:SS
        const parts = str.match(/(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?/);
        if (parts) {
            const [_, y, m, d, h, min] = parts.map(Number);
            // If it's pure MySQL local datetime (no Z or offset in string), use local time
            const isLocal = !str.includes('Z') && !str.includes('+') && !str.match(/-\d{2}:\d{2}$/);
            const dateObj = isLocal ? new Date(y, m - 1, d, h, min) : new Date(str);
            if (!isNaN(dateObj.getTime())) {
                const persianDate = dateObj.toLocaleDateString('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit' });
                const persianTime = dateObj.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
                return `${persianDate} - ${persianTime}`;
            }
        }

        // Regex for date-only: YYYY-MM-DD
        const dateOnlyParts = str.match(/(\d{4})-(\d{2})-(\d{2})/);
        if (dateOnlyParts) {
            const [_, y, m, d] = dateOnlyParts.map(Number);
            const dateObj = new Date(y, m - 1, d);
            if (!isNaN(dateObj.getTime())) {
                return dateObj.toLocaleDateString('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit' });
            }
        }

        const parsedDate = new Date(str);
        if (!isNaN(parsedDate.getTime())) {
            const persianDate = parsedDate.toLocaleDateString('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit' });
            const persianTime = parsedDate.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
            return `${persianDate} - ${persianTime}`;
        }

        return str;
    } catch {
        return String(rawDate);
    }
};

export interface ConditionDateInfo {
    formattedDate: string;
    isUpdateDate: boolean;
    dateLabel: string;        // 'بروزرسانی:' or 'تاریخ ایجاد:'
    longLabel: string;        // 'تاریخ و ساعت آخرین بروزرسانی:' or 'تاریخ و ساعت ایجاد:'
    createdDateFormatted?: string;
    updatedDateFormatted?: string;
}

export const getConditionDateInfo = (condition: CarSaleCondition | Partial<CarSaleCondition> | any): ConditionDateInfo => {
    if (!condition) {
        return {
            formattedDate: '—',
            isUpdateDate: false,
            dateLabel: 'تاریخ ایجاد:',
            longLabel: 'تاریخ و ساعت ایجاد:'
        };
    }

    const rawUpdate = condition.updatedAt || condition.updated_at || condition.last_update || condition.last_updated;
    const rawCreate = condition.createdAt || condition.created_at || condition.date || condition.timestamp;

    const hasValidUpdate = isValidDateString(rawUpdate);
    const hasValidCreate = isValidDateString(rawCreate);

    const formattedUpdate = hasValidUpdate ? parseAndFormatPersianDateTime(rawUpdate) : '';
    const formattedCreate = hasValidCreate ? parseAndFormatPersianDateTime(rawCreate) : '';

    if (hasValidUpdate && formattedUpdate) {
        return {
            formattedDate: formattedUpdate,
            isUpdateDate: true,
            dateLabel: 'بروزرسانی:',
            longLabel: 'تاریخ و ساعت آخرین بروزرسانی:',
            updatedDateFormatted: formattedUpdate,
            createdDateFormatted: formattedCreate || undefined
        };
    }

    // اگر تاریخ بروزرسانی معلوم نبود، تاریخ ایجاد را می‌نویسد
    if (hasValidCreate && formattedCreate) {
        return {
            formattedDate: formattedCreate,
            isUpdateDate: false,
            dateLabel: 'تاریخ ایجاد:',
            longLabel: 'تاریخ و ساعت ایجاد:',
            createdDateFormatted: formattedCreate
        };
    }

    return {
        formattedDate: 'نامشخص',
        isUpdateDate: false,
        dateLabel: 'تاریخ ایجاد:',
        longLabel: 'تاریخ و ساعت ایجاد:'
    };
};

export const formatConditionDateTime = (condition: CarSaleCondition | Partial<CarSaleCondition> | any): string => {
    const info = getConditionDateInfo(condition);
    return info.formattedDate;
};

/**
 * Resolves any user identifier (username, email, ID, or name) to Persian First and Last Name (نام و نام خانوادگی).
 */
export const resolveUserFullName = (
    identifier?: string | number | null, 
    customStaffList?: StaffUser[]
): string => {
    if (identifier === null || identifier === undefined) return '';
    const raw = String(identifier).trim();
    if (!raw || raw === 'undefined' || raw === 'null') return '';

    // If it's already a clean Persian full name (has Persian letters, no @, not "admin")
    const hasPersian = /[\u0600-\u06FF]/.test(raw);
    const hasAt = raw.includes('@');
    
    // Static well-known system dictionary for quick matching
    const knownDictionary: Record<string, string> = {
        'admin': 'مدیر سیستم (سید علی حسینی)',
        'administrator': 'مدیر سیستم (سید علی حسینی)',
        'hoseini': 'سید علی حسینی',
        'hoseinikhodro': 'سید علی حسینی',
        'hoseinikhodro@gmail.com': 'سید علی حسینی',
        'tahayori': 'علیرضا طاهری',
        'tahayori1': 'علیرضا طاهری',
        'tahayori1@gmail.com': 'علیرضا طاهری',
        'taha': 'طاها طاهری',
        'system': 'کاربر سیستم',
        'سیستم': 'کاربر سیستم',
        'کاربر سیستم': 'کاربر سیستم',
    };

    const key = raw.toLowerCase().trim();
    if (knownDictionary[key]) {
        return knownDictionary[key];
    }

    // Check custom staff list or cached staff list
    const staff = (customStaffList && customStaffList.length > 0) ? customStaffList : cachedStaffUsers;
    if (staff && staff.length > 0) {
        const found = staff.find(u => {
            const uName = (u.username || '').toLowerCase().trim();
            const uEmail = (u.email || '').toLowerCase().trim();
            const uId = String(u.id);
            const uMobile = (u.mobile || '').replace(/\D/g, '');
            const cleanRaw = raw.replace(/\D/g, '');

            return (
                uName === key ||
                uEmail === key ||
                (hasAt && uEmail.split('@')[0] === key.split('@')[0]) ||
                uId === raw ||
                (cleanRaw && cleanRaw.length >= 7 && uMobile && uMobile.endsWith(cleanRaw))
            );
        });

        if (found && (found.fullName || found.full_name)) {
            return (found.fullName || found.full_name || '').trim();
        }
    }

    // Check localStorage currentUser info
    try {
        const storedFullName = localStorage.getItem('currentUserFullName') || localStorage.getItem('userFullName');
        const storedUsername = localStorage.getItem('currentUsername') || localStorage.getItem('username');
        if (storedFullName && storedUsername && storedUsername.toLowerCase() === key) {
            return storedFullName;
        }
    } catch {}

    // If it contains Persian letters and is at least 3 chars long and no @, treat it as full name
    if (hasPersian && !hasAt) {
        return raw;
    }

    // If it is an email, check if the username part matches knownDictionary
    if (hasAt) {
        const userPart = raw.split('@')[0].toLowerCase();
        if (knownDictionary[userPart]) {
            return knownDictionary[userPart];
        }
    }

    return raw;
};

const normalizeCondition = (condition: any): CarSaleCondition => {
    if (!condition) return condition;

    const { 
        indeed_status, 
        is_public, 
        stock_quantity, 
        stock, 
        stock_qty, 
        qty, 
        inventory, 
        updatedAt,
        updated_at,
        last_update,
        last_updated,
        createdAt,
        created_at,
        created_by,
        createdBy,
        created_by_name,
        createdByName,
        updated_by,
        updatedBy,
        updated_by_name,
        updatedByName,
        ...restOfApiData 
    } = condition;
    
    const colorsArray = typeof condition.colors === 'string'
        ? condition.colors.split(',').map((c: string) => c.trim()).filter(Boolean)
        : Array.isArray(condition.colors)
            ? condition.colors
            : [];

    const rawStock = stock_quantity !== undefined ? stock_quantity
                     : stock !== undefined ? stock
                     : stock_qty !== undefined ? stock_qty
                     : qty !== undefined ? qty
                     : inventory !== undefined ? inventory
                     : 0;

    const hasValidUpdate = isValidDateString(updatedAt || updated_at || last_update || last_updated);
    const hasValidCreate = isValidDateString(createdAt || created_at);

    const updateStamp = hasValidUpdate ? (updatedAt || updated_at || last_update || last_updated) : null;
    const createStamp = hasValidCreate ? (createdAt || created_at) : null;

    const creatorNameVal = created_by_name || createdByName || null;
    const creatorUserVal = created_by || createdBy || restOfApiData.author || creatorNameVal || null;
    const creatorResolvedFullName = resolveUserFullName(creatorNameVal || creatorUserVal) || creatorNameVal || creatorUserVal || 'کاربر سیستم';

    const updaterNameVal = updated_by_name || updatedByName || null;
    const updaterUserVal = updated_by || updatedBy || updaterNameVal || null;
    const updaterResolvedFullName = updaterUserVal ? (resolveUserFullName(updaterNameVal || updaterUserVal) || updaterNameVal || updaterUserVal) : null;
            
    return { 
        ...restOfApiData, 
        document_status: indeed_status,
        colors: colorsArray,
        is_public: !!is_public,
        stock_quantity: parseInt(rawStock, 10) || 0,
        created_by: creatorUserVal,
        createdBy: creatorUserVal,
        created_by_name: creatorResolvedFullName,
        updated_by: updaterUserVal,
        updatedBy: updaterUserVal,
        updated_by_name: updaterResolvedFullName,
        updatedAt: updateStamp,
        updated_at: updateStamp,
        createdAt: createStamp,
        created_at: createStamp,
    } as CarSaleCondition;
};

const denormalizeCondition = (condition: Omit<CarSaleCondition, 'id'> | CarSaleCondition) => {
    const { document_status, ...restOfAppData } = condition;
    const stockQtyVal = typeof condition.stock_quantity === 'number' 
        ? condition.stock_quantity 
        : parseInt(condition.stock_quantity as any, 10) || 0;

    const creatorVal = condition.created_by || condition.createdBy || condition.created_by_name || null;
    const creatorFullName = condition.created_by_name || resolveUserFullName(creatorVal) || creatorVal;

    const updaterVal = condition.updated_by || condition.updatedBy || condition.updated_by_name || null;
    const updaterFullName = condition.updated_by_name || (updaterVal ? resolveUserFullName(updaterVal) : null) || updaterVal;
    
    // Convert all datetime fields strictly to MySQL 'YYYY-MM-DD HH:MM:SS' format
    const createdAtVal = toMySQLDateTime(condition.createdAt || condition.created_at);
    const updatedAtVal = toMySQLDateTime(condition.updatedAt || condition.updated_at);

    return {
        ...restOfAppData,
        indeed_status: document_status,
        colors: Array.isArray(condition.colors) ? condition.colors.join(',') : '',
        is_public: condition.is_public ? 1 : 0,
        stock_quantity: stockQtyVal,
        created_by: creatorVal,
        createdBy: creatorVal,
        created_by_name: creatorFullName,
        createdByName: creatorFullName,
        updated_by: updaterVal,
        updatedBy: updaterVal,
        updated_by_name: updaterFullName,
        updatedByName: updaterFullName,
        createdAt: createdAtVal,
        created_at: createdAtVal,
        updatedAt: updatedAtVal,
        updated_at: updatedAtVal,
        last_update: updatedAtVal,
        last_updated: updatedAtVal,
        stock: stockQtyVal,
        stock_qty: stockQtyVal,
        qty: stockQtyVal,
        inventory: stockQtyVal,
        quantity: stockQtyVal,
        stockQuantity: stockQtyVal,
        stockQty: stockQtyVal,
        stock_count: stockQtyVal,
        count: stockQtyVal,
        stock_quantity_str: String(stockQtyVal),
        stock_qty_str: String(stockQtyVal),
        stock_str: String(stockQtyVal),
        qty_str: String(stockQtyVal),
        inventory_str: String(stockQtyVal),
        quantity_str: String(stockQtyVal),
        stockQuantity_str: String(stockQtyVal),
        stockQty_str: String(stockQtyVal),
        stock_count_str: String(stockQtyVal),
        count_str: String(stockQtyVal)
    };
};

export const getConditions = async (): Promise<CarSaleCondition[]> => {
    const response = await fetchGetWithOfflineCache(`${API_BASE_URL}/conditions`, { headers: getAuthHeaders() });
    const data = await handleResponse(response);
    return Array.isArray(data) ? data.map(normalizeCondition) : [];
};

/**
 * Public-safe inventory feed: strictly excludes private items and strips internal owner/audit fields.
 */
export const getPublicConditions = async (): Promise<CarSaleCondition[]> => {
    const response = await fetchGetWithOfflineCache(
        `${API_BASE_URL}/conditions`,
        { headers: { 'Content-Type': 'application/json' } },
        15000,
        true
    );
    const data = await handleResponse(response, { suppressAuthRedirect: true });
    if (!Array.isArray(data)) return [];
    return data
        .map(normalizeCondition)
        .filter((c) => c.is_public !== false)
        .map((c) => ({
            id: c.id,
            status: c.status,
            car_model: c.car_model,
            model: c.model,
            sale_type: c.sale_type,
            pay_type: c.pay_type,
            document_status: c.document_status,
            colors: Array.isArray(c.colors) ? c.colors : [],
            delivery_time: c.delivery_time,
            initial_deposit: c.initial_deposit,
            descriptions: c.descriptions,
            is_public: true,
            stock_quantity: c.stock_quantity,
            updatedAt: c.updatedAt || c.updated_at || c.last_update || c.last_updated || null,
        }));
};

export const getConditionsByCarModel = async (carModel: string): Promise<CarSaleCondition[]> => {
    const response = await fetchGetWithOfflineCache(`${API_BASE_URL}/conditions?CarModel=${encodeURIComponent(carModel)}`, { headers: getAuthHeaders() });
    const data = await handleResponse(response);
    return Array.isArray(data) ? data.map(normalizeCondition) : [];
};

export const createCondition = async (condition: Omit<CarSaleCondition, 'id'>): Promise<CarSaleCondition> => {
    ensureOnline();
    const nowMysql = toMySQLDateTime();
    const payload = {
        ...condition,
        updatedAt: nowMysql,
        updated_at: nowMysql,
        createdAt: condition.createdAt ? toMySQLDateTime(condition.createdAt) : (condition.created_at ? toMySQLDateTime(condition.created_at) : nowMysql),
        created_at: condition.created_at ? toMySQLDateTime(condition.created_at) : (condition.createdAt ? toMySQLDateTime(condition.createdAt) : nowMysql),
    };
    const response = await fetch(`${API_BASE_URL}/conditions`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(denormalizeCondition(payload)),
    });
    const newCondition = await handleResponse(response);
    const normalized = normalizeCondition(newCondition);
    if (!normalized.updatedAt) normalized.updatedAt = nowMysql;
    return normalized;
};

export const updateCondition = async (id: number, updatedCondition: CarSaleCondition): Promise<CarSaleCondition> => {
    ensureOnline();
    const nowMysql = toMySQLDateTime();
    const payload = {
        ...updatedCondition,
        updatedAt: nowMysql,
        updated_at: nowMysql,
        createdAt: updatedCondition.createdAt ? toMySQLDateTime(updatedCondition.createdAt) : (updatedCondition.created_at ? toMySQLDateTime(updatedCondition.created_at) : undefined),
        created_at: updatedCondition.created_at ? toMySQLDateTime(updatedCondition.created_at) : (updatedCondition.createdAt ? toMySQLDateTime(updatedCondition.createdAt) : undefined)
    };
    const response = await fetch(`${API_BASE_URL}/conditions`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(denormalizeCondition(payload)),
    });
    const resultCondition = await handleResponse(response);
    const normalized = resultCondition ? normalizeCondition(resultCondition) : payload;
    if (!normalized.updatedAt) normalized.updatedAt = nowMysql;
    return normalized;
};

export const deleteCondition = async (id: number): Promise<void> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/conditions`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        body: JSON.stringify({ id }),
    });
    return handleResponse(response);
};

// --- Users (Sales Leads) ---
export interface Reference {
    reference: string;
}

export const getUserByNumber = async (number: string): Promise<User | null> => {
    const cleanNum = (number || '').replace(/\D/g, '').replace(/^0+/, '');
    try {
        const response = await fetch(`${API_BASE_URL}/user?number=${cleanNum || number}`, { headers: getAuthHeaders() });
        const data = await handleResponse(response);
        if (Array.isArray(data) && data.length > 0) {
            const first = data[0];
            // Check if it's a real user record and not webhook echo metadata
            if (first && (first.id || first.Number || first.FullName) && !first.webhookUrl && !first.headers) {
                return first;
            }
        }
    } catch (e) {
        console.warn("Direct user-by-number fetch failed:", e);
    }

    // Reliable fallback: search via /users?search=...
    try {
        const searchTarget = cleanNum || number;
        if (searchTarget) {
            const users = await getUsers({ search: searchTarget, items: 10 });
            if (Array.isArray(users) && users.length > 0) {
                const match = users.find(u => {
                    const uClean = (u.Number || '').replace(/\D/g, '').replace(/^0+/, '');
                    return uClean === searchTarget || (u.Number && u.Number.includes(searchTarget));
                });
                return match || users[0];
            }
        }
    } catch (e) {
        console.warn("Fallback search user by number failed:", e);
    }
    return null;
};

export const getLeadHistory = async (number: string): Promise<LeadMessage[]> => {
    try {
        const response = await fetchGetWithOfflineCache(`${API_BASE_URL}/users/history?number=${number}`, { headers: getAuthHeaders() });
        const data = await handleResponse(response);
        return Array.isArray(data) ? data : [];
    } catch (e) {
        console.warn("Failed to fetch lead history:", e);
        return [];
    }
};

export interface GetUsersParams {
    search?: string;
    items?: number | 'all' | string;
    Province?: string;
    City?: string;
    reference?: string;
    leadStatus?: string;
    crmPerson?: string;
    lastEditedBy?: string;
}

export const getUsers = async (params?: GetUsersParams): Promise<User[]> => {
    let url = `${API_BASE_URL}/users`;
    if (params) {
        const queryParams = new URLSearchParams();
        if (params.search && params.search.trim()) {
            queryParams.append('search', params.search.trim());
        }
        if (params.items !== undefined && params.items !== null && params.items !== '') {
            queryParams.append('items', String(params.items));
        }
        if (params.Province && params.Province !== 'all' && params.Province.trim()) {
            queryParams.append('Province', params.Province.trim());
        }
        if (params.City && params.City !== 'all' && params.City.trim()) {
            queryParams.append('City', params.City.trim());
        }
        if (params.reference && params.reference !== 'all' && params.reference.trim()) {
            queryParams.append('reference', params.reference.trim());
        }
        if (params.leadStatus && params.leadStatus !== 'all' && params.leadStatus.trim()) {
            queryParams.append('leadStatus', params.leadStatus.trim());
        }
        if (params.crmPerson && params.crmPerson !== 'all' && params.crmPerson.trim()) {
            queryParams.append('crmPerson', params.crmPerson.trim());
        }
        if (params.lastEditedBy && params.lastEditedBy !== 'all' && params.lastEditedBy.trim()) {
            queryParams.append('lastEditedBy', params.lastEditedBy.trim());
        }
        const qs = queryParams.toString();
        if (qs) {
            url += `?${qs}`;
        }
    }
    const response = await fetchGetWithOfflineCache(url, { headers: getAuthHeaders() });
    const data = await handleResponse(response);
    if (!Array.isArray(data)) return [];

    // Client-side safety slice if items limit was requested and backend returned more
    if (params?.items && params.items !== 'all') {
        const limit = Number(params.items);
        if (!isNaN(limit) && limit > 0 && data.length > limit) {
            return data.slice(0, limit);
        }
    }

    return data;
};

export const getReferences = async (): Promise<Reference[]> => {
    const response = await fetchGetWithOfflineCache(`${API_BASE_URL}/users/refrences/`, { headers: getAuthHeaders() });
    const data = await handleResponse(response);
    return Array.isArray(data) ? data : [];
};

export const getUsersByCarModel = async (carModel: string): Promise<User[]> => {
    const response = await fetchGetWithOfflineCache(`${API_BASE_URL}/users/cars?CarModel=${encodeURIComponent(carModel)}`, { headers: getAuthHeaders() });
    const data = await handleResponse(response);
    return Array.isArray(data) ? data : [];
};

export const createUser = async (user: Omit<User, 'id'>): Promise<User> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/users`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(user),
    });
    const result = await handleResponse(response);

    // 1. Check all standard ID properties that webhook or database can return
    let resolvedId: number | undefined;
    if (result) {
        if (typeof result === 'number' && !isNaN(result)) {
            resolvedId = result;
        } else if (Array.isArray(result) && result[0]) {
            const first = result[0];
            const candidate = first.id ?? first.customerId ?? first.customer_id ?? first.userId ?? first.insertId;
            if (candidate !== undefined && candidate !== null && !isNaN(Number(candidate))) {
                resolvedId = Number(candidate);
            }
        } else if (typeof result === 'object') {
            const candidate = result.id ?? result.customerId ?? result.customer_id ?? result.userId ?? result.insertId ?? result.data?.id ?? result.user?.id;
            if (candidate !== undefined && candidate !== null && !isNaN(Number(candidate))) {
                resolvedId = Number(candidate);
            }
        }
    }

    // 2. If ID is still not directly provided in response, query by phone number to obtain the newly generated customer ID
    if (!resolvedId && user.Number) {
        try {
            const fetched = await getUserByNumber(user.Number);
            if (fetched && fetched.id && !isNaN(Number(fetched.id))) {
                resolvedId = Number(fetched.id);
            }
        } catch (fetchErr) {
            console.warn("Could not query newly created user ID by phone number:", fetchErr);
        }
    }

    const finalUser: User = {
        ...user,
        ...(result && typeof result === 'object' && !Array.isArray(result) ? result : {}),
        id: (resolvedId || Date.now()) as number
    };

    return finalUser;
};

export const updateUser = async (id: number, updatedUser: User): Promise<User> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/users`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(updatedUser),
    });
    const resultUser = await handleResponse(response);
    return (resultUser && (resultUser.id || resultUser.FullName)) ? { ...updatedUser, ...resultUser } : updatedUser;
};

export const deleteUser = async (id: number): Promise<void> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/users`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        body: JSON.stringify({ id }),
    });
    return handleResponse(response);
};

// --- Announcements (CRM Organizational Announcements) ---
const ANNOUNCEMENTS_URL = `${API_BASE_URL}/crm/anouncement`;

// Ensure no legacy persistent browser data remains
try {
    if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('crm_org_announcements_store_v1');
    }
} catch (_) {}

export const getAnnouncements = async (): Promise<Announcement[]> => {
    let response: Response;
    try {
        response = await fetchGetWithOfflineCache(
            ANNOUNCEMENTS_URL,
            { headers: getAuthHeaders() },
            15000
        );
    } catch (firstErr) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        response = await fetchGetWithOfflineCache(
            ANNOUNCEMENTS_URL,
            { headers: getAuthHeaders() },
            15000
        );
    }
    const data = await handleResponse(response);
    let items: any[] = [];
    if (Array.isArray(data)) {
        items = data;
    } else if (data && Array.isArray(data.data)) {
        items = data.data;
    } else if (data && Array.isArray(data.announcements)) {
        items = data.announcements;
    } else if (data && typeof data === 'object') {
        items = [data];
    }
    const mappedItems: Announcement[] = items.map((item: any) => {
        const rawCreated = item.createdAt || item.created_at;
        const rawUpdated = item.updatedAt || item.updated_at;
        const mysqlCreated = rawCreated ? toMySQLDateTime(rawCreated) : toMySQLDateTime();
        const mysqlUpdated = rawUpdated ? toMySQLDateTime(rawUpdated) : undefined;

        // Parse tags safely
        let tags: string[] = [];
        if (Array.isArray(item.tags)) {
            tags = item.tags;
        } else if (typeof item.tags === 'string' && item.tags.trim()) {
            try {
                const parsed = JSON.parse(item.tags);
                tags = Array.isArray(parsed) ? parsed : [item.tags];
            } catch {
                tags = item.tags.split(',').map((t: string) => t.trim()).filter(Boolean);
            }
        }

        // Strictly convert isUrgent and isFromEmail to boolean to avoid 0 rendering in JSX
        const isUrgent = Boolean(item.isUrgent === 1 || item.isUrgent === true || item.isUrgent === '1' || item.isUrgent === 'true');
        const isFromEmail = Boolean(item.isFromEmail === 1 || item.isFromEmail === true || item.isFromEmail === '1' || item.isFromEmail === 'true');

        // Extract and normalize title and content/summary
        const title = (item.title !== undefined && item.title !== null && String(item.title).trim() !== '')
            ? String(item.title)
            : (item.Title || item.subject || item.Subject || item.name || 'بدون عنوان');
        
        const content = (item.content !== undefined && item.content !== null)
            ? String(item.content)
            : (item.Content || item.summary || item.Summary || item.description || item.Description || item.body || item.text || '');

        const author = item.author || item.createdBy || item.created_by || 'مدیریت بازرگانی';
        const createdBy = item.createdBy || item.created_by || item.author || 'مدیریت بازرگانی';
        const updatedBy = item.updatedBy || item.updated_by || item.updater || item.lastModifiedBy || undefined;

        const mapped: any = {
            ...item,
            id: Number(item.id) || item.id,
            title,
            content,
            author,
            createdBy,
            ...(updatedBy ? { updatedBy } : {}),
            tags,
            isUrgent,
            isFromEmail,
            createdAt: mysqlCreated,
            ...(mysqlUpdated ? { updatedAt: mysqlUpdated } : {}),
        };
        delete mapped.created_at;
        delete mapped.updated_at;
        return mapped as Announcement;
    });

    // Sort from newest to oldest (by createdAt timestamp descending, then by numeric id descending)
    return mappedItems.sort((a, b) => {
        const timeA = a.createdAt ? new Date(a.createdAt.includes('T') ? a.createdAt : a.createdAt.replace(' ', 'T')).getTime() : 0;
        const timeB = b.createdAt ? new Date(b.createdAt.includes('T') ? b.createdAt : b.createdAt.replace(' ', 'T')).getTime() : 0;
        if (!isNaN(timeA) && !isNaN(timeB) && timeA > 0 && timeB > 0 && timeA !== timeB) {
            return timeB - timeA;
        }
        return (Number(b.id) || 0) - (Number(a.id) || 0);
    });
};

export const createAnnouncement = async (announcement: Partial<Announcement>): Promise<Announcement> => {
    ensureOnline();
    const mysqlDateTime = toMySQLDateTime(announcement.createdAt);
    const createdBy = announcement.createdBy || announcement.author || 'مدیریت بازرگانی';
    const author = announcement.author || createdBy;
    const payload: any = {
        ...announcement,
        author,
        createdBy,
        createdAt: mysqlDateTime,
    };
    delete payload.created_at;
    delete payload.updated_at;

    const response = await fetch(ANNOUNCEMENTS_URL, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
    });
    const result = await handleResponse(response);

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('app-refresh'));
    }

    return result || (payload as Announcement);
};

export const updateAnnouncement = async (announcement: Announcement): Promise<Announcement> => {
    ensureOnline();
    const updatedMysql = toMySQLDateTime();
    const payload: any = {
        ...announcement,
        author: announcement.author || announcement.createdBy || 'مدیریت بازرگانی',
        createdBy: announcement.createdBy || announcement.author || 'مدیریت بازرگانی',
        updatedBy: announcement.updatedBy || 'کاربر سیستم',
        updatedAt: updatedMysql,
    };
    if (announcement.createdAt) {
        payload.createdAt = toMySQLDateTime(announcement.createdAt);
    }
    delete payload.created_at;
    delete payload.updated_at;

    const response = await fetch(ANNOUNCEMENTS_URL, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
    });
    const result = await handleResponse(response);

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('app-refresh'));
    }

    return result || payload;
};

export const deleteAnnouncement = async (id: number): Promise<void> => {
    ensureOnline();
    const response = await fetch(ANNOUNCEMENTS_URL, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        body: JSON.stringify({ id }),
    });
    await handleResponse(response);

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('app-refresh'));
    }
};

// --- Customer Journals (CRM Reports) ---

const JOURNALS_URL = `${API_BASE_URL}/CustomerJournals`;

export const getCustomerJournals = async (userNumberOrId: number | string): Promise<CustomerJournal[]> => {
    const rawValue = String(userNumberOrId || '').trim();
    if (!rawValue) return [];

    // Normalize Persian and Arabic digits
    const normalizedDigits = rawValue
        .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString())
        .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
        .trim();

    const isNumericId = /^\d+$/.test(normalizedDigits) && Number(normalizedDigits) > 0 && !normalizedDigits.startsWith('09') && normalizedDigits.length <= 8;

    let targetUrl = '';
    if (isNumericId) {
        targetUrl = `${JOURNALS_URL}?userId=${encodeURIComponent(normalizedDigits)}`;
    } else {
        const queryNumber = normalizedDigits || rawValue;
        targetUrl = `${JOURNALS_URL}?number=${encodeURIComponent(queryNumber)}`;
    }

    const response = await fetchWithTimeout(targetUrl, {
        method: 'GET',
        headers: getAuthHeaders()
    }, 30000);
    const data = await handleResponse(response);
    
    let list: CustomerJournal[] = [];
    if (Array.isArray(data)) {
        list = data;
    } else if (data && Array.isArray(data.data)) {
        list = data.data;
    } else if (data && Array.isArray(data.items)) {
        list = data.items;
    } else if (data && typeof data === 'object' && (data.content || data.id)) {
        list = [data as CustomerJournal];
    }

    return list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
};

export const createCustomerJournal = async (journal: Omit<CustomerJournal, 'id' | 'createdAt'> & { 
    number?: string; 
    customerNumber?: string;
    customerId?: number | string;
    customer_id?: number | string;
    userId?: number | string;
}): Promise<CustomerJournal> => {
    ensureOnline();

    const rawId = journal.userId ?? journal.customerId ?? journal.customer_id;
    let numId: number | undefined = undefined;
    if (rawId !== undefined && rawId !== null && String(rawId).trim() !== '') {
        const parsed = Number(rawId);
        if (!isNaN(parsed) && parsed > 0) {
            numId = parsed;
        }
    }

    let resolvedNumber = (journal.number || journal.customerNumber || '').trim();

    // If ID is missing but phone number is present, resolve customer ID via number query
    if (!numId && resolvedNumber) {
        try {
            const u = await getUserByNumber(resolvedNumber);
            if (u && u.id && !isNaN(Number(u.id))) {
                numId = Number(u.id);
            }
        } catch (e) {
            console.warn("Could not resolve customer ID from number:", e);
        }
    }

    const payload: Record<string, any> = {
        ...journal,
        createdAt: new Date().toLocaleString('fa-IR'),
        created_at: new Date().toISOString()
    };

    if (numId !== undefined) {
        payload.userId = numId;
        payload.customerId = numId;
        payload.customer_id = numId;
    }

    if (resolvedNumber) {
        payload.number = resolvedNumber;
        payload.customerNumber = resolvedNumber;
    }

    const response = await fetch(JOURNALS_URL, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
    });
    const result = await handleResponse(response);
    
    return result;
};

/**
 * Public-safe survey submission used by unique customer survey links (?survey=<token>).
 * Never reloads the page on 401 and never sends an empty/invalid auth header if guest.
 */
export const submitPublicSurveyJournal = async (payload: {
    content: string;
    tokenId: string;
    userId?: number;
    customerNumber?: string;
    author?: string;
}): Promise<CustomerJournal> => {
    ensureOnline();

    const body: Record<string, any> = {
        content: payload.content,
        author: payload.author || 'نظرسنجی آنلاین مشتری',
        type: 'SURVEY',
        createdAt: new Date().toLocaleString('fa-IR'),
        created_at: new Date().toISOString(),
        surveyTokenId: payload.tokenId,
    };

    if (payload.userId && Number.isFinite(payload.userId) && payload.userId > 0) {
        const numId = Math.round(payload.userId);
        body.userId = numId;
        body.customerId = numId;
        body.customer_id = numId;
    }

    if (payload.customerNumber?.trim()) {
        const cleanNum = payload.customerNumber.trim();
        body.number = cleanNum;
        body.customerNumber = cleanNum;
    }

    const token = localStorage.getItem('authToken') || sessionStorage.getItem('authToken');
    const headers: HeadersInit = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };

    const response = await fetchWithTimeout(
        `${API_BASE_URL}/public/survey`,
        {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
        },
        20000
    );

    if (response.status === 401 || response.status === 403) {
        throw new Error('سرور اجازه ثبت پاسخ بدون ورود را نداد. لطفاً با نمایندگی تماس بگیرید.');
    }

    return handleResponse(response, { suppressAuthRedirect: true });
};

export const getAllCustomerJournals = async (): Promise<CustomerJournal[]> => {
    const response = await fetchGetWithOfflineCache(`${JOURNALS_URL}?limit=5000`, { headers: getAuthHeaders() }, 30000);
    const data = await handleResponse(response);
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.data)) return data.data;
    if (data && Array.isArray(data.items)) return data.items;
    if (data && typeof data === 'object' && (data.content || data.id)) return [data as CustomerJournal];
    return [];
};

export interface AllSurveysResult {
    generatedAt: string;
    totalSurveys: number;
    totalJournalSurveys: number;
    submissionSurveysCount: number;
    surveys: CustomerJournal[];
}

export const getAllSurveyJournals = async (forceRefresh = false): Promise<AllSurveysResult> => {
    const url = `${API_BASE_URL}/surveys/all${forceRefresh ? '?refresh=1' : ''}`;
    try {
        const response = forceRefresh
            ? await fetchWithTimeout(url, { headers: getAuthHeaders() }, 45000)
            : await fetchGetWithOfflineCache(url, { headers: getAuthHeaders() }, 45000);
        const data = await handleResponse(response);
        if (data && Array.isArray(data.surveys)) {
            return {
                generatedAt: data.generatedAt || new Date().toISOString(),
                totalSurveys: Number(data.totalSurveys ?? data.surveys.length),
                totalJournalSurveys: Number(data.totalJournalSurveys ?? 0),
                submissionSurveysCount: Number(data.submissionSurveysCount ?? 0),
                surveys: data.surveys as CustomerJournal[],
            };
        }
    } catch (e) {
        console.warn('Fast /surveys/all endpoint fallback to CustomerJournals:', e);
    }
    const fallback = await getAllCustomerJournals();
    return {
        generatedAt: new Date().toISOString(),
        totalSurveys: fallback.length,
        totalJournalSurveys: fallback.length,
        submissionSurveysCount: 0,
        surveys: fallback,
    };
};

const collectCarImageUrls = (cars: Car[]): string[] => {
    const urls: string[] = [];
    for (const car of cars) {
        if (car.main_image_url) urls.push(car.main_image_url);
        if (car.front_image_url) urls.push(car.front_image_url);
        if (car.side_image_url) urls.push(car.side_image_url);
        if (car.rear_image_url) urls.push(car.rear_image_url);
        if (car.dashboard_image_url) urls.push(car.dashboard_image_url);
        if (car.interior_image_1_url) urls.push(car.interior_image_1_url);
        if (car.interior_image_2_url) urls.push(car.interior_image_2_url);
    }
    return urls;
};

export interface PublicCatalogPageResult {
    items: Car[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    brands: string[];
}

export const getPublicCatalogPage = async (params: {
    page?: number;
    limit?: number;
    brand?: string;
    search?: string;
    forceRefresh?: boolean;
}): Promise<PublicCatalogPageResult> => {
    const qs = new URLSearchParams();
    qs.set('page', String(params.page || 1));
    qs.set('limit', String(params.limit || 16));
    if (params.brand && params.brand !== 'all') qs.set('brand', params.brand);
    if (params.search && params.search.trim()) qs.set('search', params.search.trim());
    const url = `${API_BASE_URL}/cars/summary?${qs.toString()}`;
    const response = await fetchGetWithOfflineCache(
        url,
        {
            headers: { 'Content-Type': 'application/json' },
            cache: params.forceRefresh ? 'no-store' : 'default',
        },
        12000,
        true
    );
    const data = await handleResponse(response, { suppressAuthRedirect: true });
    return {
        items: Array.isArray(data?.items) ? data.items : [],
        total: Number(data?.total) || 0,
        page: Number(data?.page) || 1,
        limit: Number(data?.limit) || (params.limit || 16),
        totalPages: Number(data?.totalPages) || 1,
        brands: Array.isArray(data?.brands) ? data.brands : [],
    };
};

export const getPublicCarById = async (id: number): Promise<Car | null> => {
    if (!Number.isFinite(id) || id <= 0) return null;
    const url = `${API_BASE_URL}/cars/${id}`;
    const response = await fetchGetWithOfflineCache(
        url,
        { headers: { 'Content-Type': 'application/json' } },
        12000,
        true
    );
    const data = await handleResponse(response, { suppressAuthRedirect: true });
    return data && typeof data === 'object' ? (data as Car) : null;
};

// --- Cars ---
export const getCars = async (): Promise<Car[]> => {
    const response = await fetchGetWithOfflineCache(`${API_BASE_URL}/cars`, { headers: getAuthHeaders() });
    const data = await handleResponse(response);
    return Array.isArray(data) ? data : [];
};

export interface CarCatalogResult {
    cars: Car[];
    updatedAtMs: number | null;
    fromCache: boolean;
}

export const getCarCatalogWithCacheInfo = async (forceRefresh = false): Promise<CarCatalogResult> => {
    const url = `${API_BASE_URL}/cars`;
    const headers: HeadersInit = { 'Content-Type': 'application/json' };
    try {
        const response = await fetchGetWithOfflineCache(
            url,
            {
                headers,
                cache: forceRefresh ? 'no-store' : 'default',
            },
            15000,
            true
        );
        const fromSwCache = response.headers.get('X-AutoLead-Cache') === 'HIT';
        const cacheHeaderTime = Number(response.headers.get('X-AutoLead-Cache-Time')) || null;
        const data = await handleResponse(response, { suppressAuthRedirect: true });
        const list = Array.isArray(data) ? data : [];
        if (fromSwCache) {
            return { cars: list, updatedAtMs: cacheHeaderTime, fromCache: true };
        }
        const entry = await getApiCacheEntry<Car[]>(url);
        return {
            cars: list,
            updatedAtMs: entry?.updatedAtMs ?? Date.now(),
            fromCache: false,
        };
    } catch (err) {
        const cached = await getApiCacheEntry<Car[]>(url);
        if (cached && Array.isArray(cached.data)) {
            notifyOfflineCacheUsed(url, cached.updatedAtMs);
            return {
                cars: cached.data,
                updatedAtMs: cached.updatedAtMs,
                fromCache: true,
            };
        }
        throw err;
    }
};

export const createCar = async (car: Omit<Car, 'id'>): Promise<Car> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/cars`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(car),
    });
    return handleResponse(response);
};

export const updateCar = async (id: number, updatedCar: Car): Promise<Car> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/cars`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(updatedCar),
    });
    const resultCar = await handleResponse(response);
    return resultCar ?? updatedCar;
};

export const deleteCar = async (id: number): Promise<void> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/cars`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        body: JSON.stringify({ id }),
    });
    return handleResponse(response);
};

// --- Car Prices ---

export const getCarPrices = async (): Promise<CarPrice[]> => {
    const response = await fetchGetWithOfflineCache(`${API_BASE_URL}/prices`, { headers: getAuthHeaders() });
    const data = await handleResponse(response);
    return Array.isArray(data) ? data : [];
};

export const getPublicCarPrices = async (): Promise<CarPrice[]> => {
    const response = await fetchGetWithOfflineCache(
        `${API_BASE_URL}/prices`,
        { headers: { 'Content-Type': 'application/json' } },
        15000,
        true
    );
    const data = await handleResponse(response, { suppressAuthRedirect: true });
    return Array.isArray(data) ? data : [];
};

export const createCarPrice = async (price: Omit<CarPrice, 'id'>): Promise<CarPrice> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/prices`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(price),
    });
    return handleResponse(response);
};

export const updateCarPrice = async (id: number, updatedPrice: CarPrice): Promise<CarPrice> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/prices`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(updatedPrice),
    });
    const resultPrice = await handleResponse(response);
    return resultPrice ?? updatedPrice;
};

export const deleteCarPrice = async (id: number): Promise<void> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/prices`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        body: JSON.stringify({ id }),
    });
    return handleResponse(response);
};

// --- Scraped Car Prices ---

const handleScrapedApiResponse = async (response: Response) => {
    if (response.ok) {
        const data = await response.json();
        return Array.isArray(data) ? data : [];
    } else {
        let errorData;
        try {
            errorData = await response.json();
        } catch (e) {
            errorData = { message: `Request failed with status ${response.status}: ${response.statusText}` };
        }
        throw new Error(errorData.message || `Request failed with status ${response.status}`);
    }
}

export const getScrapedCarPrices = async (): Promise<ScrapedCarPrice[]> => {
    const SCRAPED_PRICES_URL = `${API_BASE_URL}/car_price`;
    const response = await fetchGetWithOfflineCache(SCRAPED_PRICES_URL, {}, 15000, true);
    return handleScrapedApiResponse(response);
};

export const getDivarPrices = async (
    model?: string,
    city?: string,
    signal?: AbortSignal
): Promise<DivarPriceItem[]> => {
    // 150-second timeout because scraper webhook may take time to collect live data
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 150000);

    if (signal) {
        signal.addEventListener('abort', () => controller.abort());
    }

    const webhookUrl = `${API_BASE_URL}/divar-prices`;
    const params = new URLSearchParams();
    if (model && model.trim()) {
        params.set('mode', model.trim());
    }
    if (city && city.trim()) {
        params.set('city', city.trim());
    }

    const queryString = params.toString();
    const primaryUrl = queryString ? `${webhookUrl}?${queryString}` : webhookUrl;
    const fallbackUrl = queryString ? `${API_BASE_URL}/divar-prices?${queryString}` : `${API_BASE_URL}/divar-prices`;

    const normalizeItems = (rawData: any, defaultCarName?: string): DivarPriceItem[] => {
        let items: any[] = [];
        if (Array.isArray(rawData)) {
            items = rawData;
        } else if (rawData && typeof rawData === 'object') {
            if (Array.isArray(rawData.data)) items = rawData.data;
            else if (Array.isArray(rawData.items)) items = rawData.items;
            else if (Array.isArray(rawData.result)) items = rawData.result;
            else if (Array.isArray(rawData.prices)) items = rawData.prices;
            else if (Array.isArray(rawData.listings)) items = rawData.listings;
            else if (Array.isArray(rawData.body)) items = rawData.body;
            else if (rawData.title || rawData.price) items = [rawData];
        }

        return items.map(item => {
            let rawPrice = item.price ?? item.price_rial ?? item.price_toman ?? item.amount ?? item.cost;
            let numPrice: number | null = null;
            if (typeof rawPrice === 'number' && !isNaN(rawPrice)) {
                numPrice = rawPrice;
            } else if (typeof rawPrice === 'string') {
                const digitsOnly = rawPrice.replace(/[^\d]/g, '');
                if (digitsOnly) numPrice = parseInt(digitsOnly, 10);
            }

            const rawKm = item.km ?? item.kilometer ?? item.mileage ?? item.usage ?? null;
            const cleanKm = rawKm !== null && rawKm !== undefined ? String(rawKm).trim() : null;

            return {
                title: item.title ?? item.name ?? item.subject ?? null,
                price: numPrice,
                km: cleanKm,
                desc: item.desc ?? item.description ?? item.details ?? null,
                car_name: item.car_name ?? item.model ?? item.car_model ?? item.model_name ?? defaultCarName ?? '',
                href: item.href ?? item.link ?? item.url ?? null
            };
        });
    };

    try {
        let response: Response | null = null;

        // Step 1: Try GET on primary webhook endpoint with mode and city query params
        try {
            response = await fetch(primaryUrl, {
                method: 'GET',
                headers: { 'Accept': 'application/json' },
                signal: controller.signal
            });

            // If GET returns 404 or 405, fallback to POST with JSON body
            if (!response.ok && (response.status === 404 || response.status === 405)) {
                response = await fetch(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify({
                        mode: model?.trim() || '',
                        model: model?.trim() || '',
                        city: city?.trim() || '',
                        car_model: model?.trim() || ''
                    }),
                    signal: controller.signal
                });
            }
        } catch (fetchErr: any) {
            if (controller.signal.aborted) throw fetchErr;

            // Step 2: Fallback to fallbackUrl
            try {
                response = await fetch(fallbackUrl, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                    signal: controller.signal
                });
            } catch (fallbackErr: any) {
                if (controller.signal.aborted) throw fallbackErr;
                // Retry POST on webhook
                response = await fetch(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify({
                        mode: model?.trim() || '',
                        model: model?.trim() || '',
                        city: city?.trim() || ''
                    }),
                    signal: controller.signal
                });
            }
        }

        if (!response || !response.ok) {
            const status = response ? response.status : 'No Response';
            throw new Error(`دریافت قیمت‌های دیوار ناموفق بود (کد: ${status})`);
        }

        const data = await parseJsonResponse(response, 'دریافت قیمت‌های دیوار', { allowEmpty: true });
        return normalizeItems(data, model);
    } finally {
        clearTimeout(timeoutId);
    }
};

export const getDivarArbitragePrices = async (
    title?: string,
    city?: string,
    signal?: AbortSignal
): Promise<DivarPriceItem[]> => {
    // 150-second timeout because scraper webhook may take time to collect live data
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 150000);

    if (signal) {
        signal.addEventListener('abort', () => controller.abort());
    }

    const webhookUrl = `${API_BASE_URL}/divar-arbitrage`;
    const params = new URLSearchParams();
    if (title && title.trim()) {
        params.set('title', title.trim());
    }
    if (city && city.trim()) {
        params.set('city', city.trim());
    }

    const queryString = params.toString();
    const primaryUrl = queryString ? `${webhookUrl}?${queryString}` : webhookUrl;
    const fallbackUrl = queryString ? `${API_BASE_URL}/divar-arbitrage?${queryString}` : `${API_BASE_URL}/divar-arbitrage`;

    const normalizeItems = (rawData: any, defaultCarName?: string): DivarPriceItem[] => {
        let items: any[] = [];
        if (Array.isArray(rawData)) {
            items = rawData;
        } else if (rawData && typeof rawData === 'object') {
            if (Array.isArray(rawData.data)) items = rawData.data;
            else if (Array.isArray(rawData.items)) items = rawData.items;
            else if (Array.isArray(rawData.result)) items = rawData.result;
            else if (Array.isArray(rawData.prices)) items = rawData.prices;
            else if (Array.isArray(rawData.listings)) items = rawData.listings;
            else if (Array.isArray(rawData.body)) items = rawData.body;
            else if (rawData.title || rawData.price) items = [rawData];
        }

        return items.map(item => {
            let rawPrice = item.price ?? item.price_rial ?? item.price_toman ?? item.middle_description_text ?? item.amount ?? item.cost;
            let numPrice: number | null = null;
            if (typeof rawPrice === 'number' && !isNaN(rawPrice)) {
                numPrice = rawPrice;
            } else if (typeof rawPrice === 'string') {
                const digitsOnly = rawPrice.replace(/[^\d]/g, '');
                if (digitsOnly) numPrice = parseInt(digitsOnly, 10);
            }

            const rawKm = item.km ?? item.top_description_text ?? item.kilometer ?? item.mileage ?? item.usage ?? null;
            const cleanKm = rawKm !== null && rawKm !== undefined ? String(rawKm).trim() : null;

            let href = item.href ?? item.link ?? item.url ?? null;
            if (!href && item.adv_id) {
                href = `https://divar.ir/v/${item.adv_id}`;
            } else if (!href && item.token) {
                href = `https://divar.ir/v/${item.token}`;
            }

            return {
                title: item.title ?? item.name ?? item.subject ?? null,
                price: numPrice,
                km: cleanKm,
                desc: item.description ?? item.desc ?? item.bottom_description_text ?? item.details ?? null,
                car_name: item.car_name ?? item.model ?? item.car_model ?? item.model_name ?? defaultCarName ?? '',
                href
            };
        });
    };

    try {
        let response: Response | null = null;

        // Step 1: Try GET on primary webhook endpoint: divar-arbitrage?title=...&city=...
        try {
            response = await fetch(primaryUrl, {
                method: 'GET',
                headers: { 'Accept': 'application/json' },
                signal: controller.signal
            });

            // If GET returns 404 or 405, fallback to POST with JSON body
            if (!response.ok && (response.status === 404 || response.status === 405)) {
                response = await fetch(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify({
                        title: title?.trim() || '',
                        city: city?.trim() || '',
                        mode: title?.trim() || '',
                        model: title?.trim() || ''
                    }),
                    signal: controller.signal
                });
            }
        } catch (fetchErr: any) {
            if (controller.signal.aborted) throw fetchErr;

            // Step 2: Fallback to fallbackUrl
            try {
                response = await fetch(fallbackUrl, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                    signal: controller.signal
                });
            } catch (fallbackErr: any) {
                if (controller.signal.aborted) throw fallbackErr;
                // Retry POST on webhook
                response = await fetch(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify({
                        title: title?.trim() || '',
                        city: city?.trim() || ''
                    }),
                    signal: controller.signal
                });
            }
        }

        if (!response || !response.ok) {
            const status = response ? response.status : 'No Response';
            let errDetail = '';
            try {
                const errJson = await response?.json();
                if (errJson?.message) errDetail = `: ${errJson.message}`;
            } catch {
                // ignore
            }
            throw new Error(`دریافت آگهی‌های آربیتراژ دیوار ناموفق بود (کد: ${status}${errDetail})`);
        }

        const data = await parseJsonResponse(response, 'دریافت آگهی‌های آربیتراژ دیوار', { allowEmpty: true });
        return normalizeItems(data, title);
    } finally {
        clearTimeout(timeoutId);
    }
};

export const getDivarAdvDetails = async (adUrl: string, signal?: AbortSignal): Promise<DivarAdvDetail[]> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 65000); // 65 seconds
    if (signal) {
        signal.addEventListener('abort', () => controller.abort());
    }

    const encodedUrl = encodeURIComponent(adUrl);
    const endpoint = `${API_BASE_URL}/divar-adv?url=${encodedUrl}`;

    try {
        const response = await fetch(endpoint, {
            method: 'GET',
            headers: { 'Accept': 'application/json' },
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (response.ok) {
            const data = await parseJsonResponse(response, 'استعلام جزئیات آگهی', { allowEmpty: true });
            if (Array.isArray(data)) return data;
            if (data && typeof data === 'object') {
                if (Array.isArray(data.data)) return data.data;
                if (Array.isArray(data.items)) return data.items;
                return [data];
            }
            return [];
        }
        throw new Error(`خطا در استعلام جزئیات آگهی (کد ${response.status})`);
    } catch (err: any) {
        clearTimeout(timeoutId);
        throw err;
    }
};

export const addCustomPrice = async (payload: {
    source_name: 'custom';
    model_name: string;
    price_rial: number;
    price_text: string;
    captured_at: string;
}): Promise<any> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/CustomPrice`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
    });
    return handleResponse(response);
};

export const getScrapedCarPriceSources = async (): Promise<CarPriceSource[]> => {
    const SCRAPED_SOURCES_URL = `${API_BASE_URL}/sources`;
    const response = await fetchGetWithOfflineCache(SCRAPED_SOURCES_URL);
    return handleScrapedApiResponse(response);
};

export const getCarPriceStats = async (): Promise<CarPriceStats[]> => {
    const STATS_URL = `${API_BASE_URL}/car_price_stats`;
    const response = await fetchGetWithOfflineCache(STATS_URL, {}, 15000, true);
    const data = await handleScrapedApiResponse(response);
    if (!Array.isArray(data)) {
        return [];
    }
    return data.map((item: any, index: number) => ({
        id: item.id ?? index,
        model_name: item.model_name,
        minimum: Number(item.min_price ?? item.minimum ?? 0),
        maximum: Number(item.max_price ?? item.maximum ?? 0),
        average: Number(parseFloat(item.avg_price ?? item.average ?? 0)) || 0,
        computed_at: item.computed_at || new Date().toISOString(),
    }));
};

// --- Active Leads (for dashboard/hot leads) ---
export const getActiveLeads = async (): Promise<ActiveLead[]> => {
    const response = await fetchGetWithOfflineCache(`${API_BASE_URL}/users/active`, { headers: getAuthHeaders() });
    const data = await handleResponse(response);
    return Array.isArray(data) ? data : [];
};

// --- Delivery Process (Old/Simulated) ---
export const getDeliveryProcesses = async (): Promise<DeliveryProcess[]> => {
    const response = await fetchGetWithOfflineCache(`${API_BASE_URL}/deliveries`, { headers: getAuthHeaders() });
    const data = await handleResponse(response);
    return Array.isArray(data) ? data : [];
};

export const createDeliveryProcess = async (delivery: Omit<DeliveryProcess, 'id'>): Promise<DeliveryProcess> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/deliveries`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(delivery),
    });
    return handleResponse(response);
};

export const updateDeliveryProcessStatus = async (id: number, status: DeliveryStatus): Promise<DeliveryProcess> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/deliveries/${id}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ status }),
    });
    return handleResponse(response);
};


// --- WhatsApp ---
export const sendMessage = async (number: string, message: string): Promise<{ Sent: string }> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/whatsapp/send`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ number, message }),
    });
    return handleResponse(response);
};

// --- SMS ---
export const sendSMS = async (number: string, message: string): Promise<{ Sent: string }> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/sms/send`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ number, message }),
    });
    return handleResponse(response);
};

// --- Bale Messenger Formatting & API ---
export function formatBalePhoneNumber(phone: string): string | null {
    let cleaned = phone.trim().replace(/\s+/g, '').replace(/[-+]/g, '');
    if (cleaned.startsWith('0098')) {
        cleaned = cleaned.substring(4);
    }
    if (cleaned.startsWith('09')) {
        cleaned = cleaned.substring(1);
    }
    if (cleaned.startsWith('9') && cleaned.length === 10) {
        return '98' + cleaned;
    }
    if (cleaned.startsWith('989') && cleaned.length === 12) {
        return cleaned;
    }
    return null;
}

export const sendBaleMessage = async (number: string, message: string, botId: number): Promise<{ message_id: string; error_data: any }> => {
    ensureOnline();
    const formattedPhone = formatBalePhoneNumber(number);
    if (!formattedPhone) {
        throw new Error('شماره تلفن نامعتبر است یا قابلیت ارسال پیام به بله را ندارد (باید شماره موبایل معتبر باشد).');
    }
    const response = await fetch(`${API_BASE_URL}/bale/send`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify({
            bot_id: botId,
            phone_number: formattedPhone,
            message_data: {
                message: {
                    text: message
                }
            }
        }),
    });
    return handleResponse(response);
};

export const sendBulkSMS = async (numbers: string[], message: string): Promise<any> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/sms/bulksend`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ number: numbers, message }),
    });
    return handleResponse(response);
};

// --- Poll / Survey ---
export const normalizeSurveyQuestion = (title: string): string => {
    if (!title) return 'سوال نظرسنجی';
    const clean = title.trim();
    if (clean.includes('سرعت')) {
        return '۱. رضایت از سرعت خدمات نمایندگی:';
    }
    if (clean.includes('فرایند') || clean.includes('تحویل خودرو') || clean.includes('مدارک') || clean.includes('زمان تحویل') || clean.includes('توضیحات هنگام')) {
        return '۲. رضایت از فرایند تحویل خودرو (مدارک، زمان، توضیحات هنگام تحویل):';
    }
    if (clean.includes('برخورد') || clean.includes('پاسخگویی') || clean.includes('پرسنل')) {
        return '۳. رضایت از برخورد و پاسخگویی پرسنل نمایندگی:';
    }
    if (clean.includes('سلامت') || clean.includes('کیفیت')) {
        return '۴. رضایت از سلامت و کیفیت خودرو تحویل‌شده:';
    }
    if (clean.includes('اطلاع') || clean.includes('پیامک') || clean.includes('تماس')) {
        return '۵. رضایت از اطلاع‌رسانی نمایندگی (تماس‌ها، پیامک‌ها و توضیحات):';
    }
    if (clean.includes('امکانات') || clean.includes('رفاهی') || clean.includes('انتظار') || clean.includes('پارکینگ') || clean.includes('نوشیدنی')) {
        return '۶. رضایت از امکانات رفاهی نمایندگی (اتاق انتظار، نوشیدنی، پارکینگ):';
    }
    return clean;
};

export const getPollAverages = async (): Promise<ProcessedPollData> => {
    const response = await fetchGetWithOfflineCache(`${API_BASE_URL}/poll/avg`, { headers: getAuthHeaders() });
    const rawData: PollApiResponseItem[] = await handleResponse(response);
    
    const result: ProcessedPollData = {
        averages: {},
        customers: [],
        inProgress: [],
        notAnswered: [],
        questions: {}
    };

    if (Array.isArray(rawData)) {
        rawData.forEach(item => {
            if (item.AverageAll) {
                result.averages = item.AverageAll;
            }
            if (item.perCustomerResults) {
                result.customers = item.perCustomerResults;
            }
            if (item.inProgress) {
                result.inProgress = item.inProgress;
            }
            if (item.NotAnswered) {
                result.notAnswered = item.NotAnswered;
            }
            if (item.fieldsGuid) {
                item.fieldsGuid.forEach(field => {
                    result.questions[field.Key] = normalizeSurveyQuestion(field.Title);
                });
            }
        });
    }

    return result;
};


// --- Settings ---

export interface ApiSettings {
    whatsappApiKey: string;
    smsApiKey: string;
    didarApiKey: string;
}

export type AppSettings = ApiSettings & DealershipInfo;

export const getSettings = async (): Promise<Partial<AppSettings>> => {
    const response = await fetch(`${API_BASE_URL}/settings`, { headers: getAuthHeaders() });
    if (response.status === 204) {
        return {};
    }
    const data = await handleResponse(response);
    // API returns an array with a single settings object
    if (Array.isArray(data) && data.length > 0) {
        return data[0];
    }
    // Fallback for empty array or other unexpected format
    return {};
};

const PUBLIC_DEALERSHIP_CACHE_KEY = '__public_dealership_info__';

const sanitizePublicDealershipInfo = (raw: any): Partial<DealershipInfo> => {
    if (!raw || typeof raw !== 'object') return {};
    return {
        dealership_name: typeof raw.dealership_name === 'string' ? raw.dealership_name : '',
        company_name: typeof raw.company_name === 'string' ? raw.company_name : '',
        logo_url: typeof raw.logo_url === 'string' ? raw.logo_url : '',
        establishment_year: raw.establishment_year ?? '',
        activity_area: typeof raw.activity_area === 'string' ? raw.activity_area : '',
        address: typeof raw.address === 'string' ? raw.address : '',
        working_hours: typeof raw.working_hours === 'string' ? raw.working_hours : '',
        google_maps_url: typeof raw.google_maps_url === 'string' ? raw.google_maps_url : '',
        neshan_maps_url: typeof raw.neshan_maps_url === 'string' ? raw.neshan_maps_url : '',
        contact_phones: typeof raw.contact_phones === 'string' ? raw.contact_phones : '',
        mobile_numbers: typeof raw.mobile_numbers === 'string' ? raw.mobile_numbers : '',
        instagram_url: typeof raw.instagram_url === 'string' ? raw.instagram_url : '',
        youtube_url: typeof raw.youtube_url === 'string' ? raw.youtube_url : '',
        telegram_channel_url: typeof raw.telegram_channel_url === 'string' ? raw.telegram_channel_url : '',
        whatsapp_channel_url: typeof raw.whatsapp_channel_url === 'string' ? raw.whatsapp_channel_url : '',
        threads_url: typeof raw.threads_url === 'string' ? raw.threads_url : '',
        competitive_advantages: typeof raw.competitive_advantages === 'string' ? raw.competitive_advantages : '',
        description: typeof raw.description === 'string' ? raw.description : '',
    };
};

/**
 * Fetches dealership contact/profile info for the public website.
 * Strictly strips all API keys and secrets before caching or returning.
 */
export const getPublicDealershipInfo = async (): Promise<Partial<DealershipInfo>> => {
    const controller = new AbortController();
    const offlineHint = typeof navigator !== 'undefined' && !navigator.onLine;
    const timer = setTimeout(() => controller.abort(), offlineHint ? 3500 : 12000);
    try {
        const response = await fetch(`${API_BASE_URL}/settings`, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
        });
        if (!response.ok || response.status === 204) {
            const cached = await getApiCacheEntry<Partial<DealershipInfo>>(PUBLIC_DEALERSHIP_CACHE_KEY);
            if (cached?.data) {
                notifyOfflineCacheUsed(PUBLIC_DEALERSHIP_CACHE_KEY, cached.updatedAtMs);
                return sanitizePublicDealershipInfo(cached.data);
            }
            return {};
        }
        const raw = await response.json();
        const item = Array.isArray(raw) ? raw[0] : raw;
        const safe = sanitizePublicDealershipInfo(item);
        await saveApiCacheEntry(PUBLIC_DEALERSHIP_CACHE_KEY, safe);
        if (safe.logo_url) {
            void warmCatalogImagesCache([safe.logo_url]);
        }
        return safe;
    } catch {
        const cached = await getApiCacheEntry<Partial<DealershipInfo>>(PUBLIC_DEALERSHIP_CACHE_KEY);
        if (cached?.data) {
            notifyOfflineCacheUsed(PUBLIC_DEALERSHIP_CACHE_KEY, cached.updatedAtMs);
            return sanitizePublicDealershipInfo(cached.data);
        }
        return {};
    } finally {
        clearTimeout(timer);
    }
};

export const updateSettings = async (settings: Partial<AppSettings>): Promise<void> => {
    ensureOnline();
    const response = await fetch(`${API_BASE_URL}/settings`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(settings),
    });
    return handleResponse(response);
};

export const updateUserCredentials = async (
    currentPasswordHash: string,
    newUsername: string,
    newPasswordHash?: string,
    currentUsername?: string,
    userId?: number
): Promise<void> => {
    ensureOnline();

    const cleanCurrentUsername = (currentUsername || '').trim();
    const cleanNewUsername = (newUsername || '').trim();
    const isUsernameChanging = Boolean(cleanNewUsername && cleanNewUsername !== cleanCurrentUsername);

    if (!isUsernameChanging && !newPasswordHash) {
        return Promise.resolve();
    }

    // 1. Verify current password directly via POST /auth (without triggering global 401 reload/logout)
    if (cleanCurrentUsername && currentPasswordHash) {
        const isCurrentValid = await verifyUserPasswordRaw(cleanCurrentUsername, currentPasswordHash);
        if (!isCurrentValid) {
            throw new Error('رمز عبور فعلی اشتباه است.');
        }
    }

    const updatedVia: string[] = [];
    const errors: string[] = [];

    // 2. If username is changing, update it via PUT /auth/user (or PUT /auth fallback)
    if (isUsernameChanging) {
        if (typeof userId === 'number') {
            try {
                const res = await fetch(`${API_BASE_URL}/auth/user`, {
                    method: 'PUT',
                    headers: getAuthHeaders(),
                    body: JSON.stringify({ id: userId, username: cleanNewUsername }),
                });
                if (res.ok) {
                    updatedVia.push('auth/user');
                } else {
                    errors.push(`auth/user (${res.status})`);
                }
            } catch (e: any) {
                errors.push(`auth/user (${e?.message || 'network'})`);
            }
        }
        if (!updatedVia.includes('auth/user')) {
            try {
                const payload: Record<string, any> = {
                    currentPassword: currentPasswordHash,
                    username: cleanNewUsername,
                };
                if (typeof userId === 'number') payload.id = userId;
                const response = await fetch(`${API_BASE_URL}/auth`, {
                    method: 'PUT',
                    headers: getAuthHeaders(),
                    body: JSON.stringify(payload),
                });
                if (response.ok) {
                    updatedVia.push('auth');
                } else {
                    errors.push(`auth (${response.status})`);
                }
            } catch (e: any) {
                errors.push(`auth (${e?.message || 'network'})`);
            }
        }
        if (updatedVia.length === 0) {
            throw new Error(`به‌روزرسانی نام کاربری روی سرور ناموفق بود. (${errors.join(' | ')})`);
        }
    }

    // 3. Change password via official endpoint: PUT /auth/user/chng with { username, password }
    if (newPasswordHash) {
        const targetUsername = isUsernameChanging ? cleanNewUsername : cleanCurrentUsername;
        if (!targetUsername) {
            throw new Error('نام کاربری برای تغییر رمز عبور مشخص نیست.');
        }
        const res = await setUserPasswordByAdmin(userId, targetUsername, newPasswordHash);
        updatedVia.push(...res.updatedVia);
    }

    if (updatedVia.length === 0) {
        throw new Error(`به‌روزرسانی اطلاعات ورود روی سرور ناموفق بود. (${errors.join(' | ')})`);
    }
};

// --- CRUD Services ---

const ZERO_CAR_DELIVERY_URL = `${API_BASE_URL}/ZeroCarDelivery`;
const CORRECTIVE_ACTIONS_URL = `${API_BASE_URL}/CorrectiveActions`;
const LEAVE_REQUESTS_URL = `${API_BASE_URL}/LeaveReguests`; // Matches provided typo
const ANONYMOUS_SUGGESTIONS_URL = `${API_BASE_URL}/AnonymousSuggestions`;
const MY_PROFILE_URL = `${API_BASE_URL}/MyProfile`;
const PERMISSIONS_URL = `${API_BASE_URL}/Permissions`;
const MEETING_MINUTES_URL = `${API_BASE_URL}/MeetingMinutes`;
const AD_CAMPAIGNS_URL = `${API_BASE_URL}/AdCampaigns`;
const ADVERTISEMENT_URL = `${API_BASE_URL}/advertisment`;
const USED_CARS_URL = `${API_BASE_URL}/UsedCars`;
const CAR_ORDERS_URL = `${API_BASE_URL}/CarOrders`;
const OVERTIME_URL = `${API_BASE_URL}/overtime`;
const CRM_URL = `${API_BASE_URL}/crm`;
const CALLOG_URL = `${API_BASE_URL}/calllog`;
const SALARY_ADVANCE_URL = `${API_BASE_URL}/SalaryAdvance`;
export const TIMESHEET_URL = `${API_BASE_URL}/timesheet`;

// Helper to sanitize payload and prevent MySQL ER_TRUNCATED_WRONG_VALUE on empty date strings or syntax errors from unquoted arrays
const sanitizePayload = <T>(item: Partial<T>): any => {
    if (!item || typeof item !== 'object') return item;
    const sanitized: any = { ...item };
    
    const knownDateFields = [
        'executionDate', 'dueDate', 'executedAt', 'registrationDate', 'createdAt', 'updatedAt',
        'targetDate', 'startDate', 'endDate', 'deliveryDate', 'purchaseDate', 'saleDate',
        'paymentDate', 'meetingDate', 'followUpDate', 'completedAt', 'crmDate', 'created_at', 'updated_at'
    ];

    for (const key of Object.keys(sanitized)) {
        const val = sanitized[key];
        if (val === undefined) {
            delete sanitized[key];
            continue;
        }
        if (Array.isArray(val)) {
            sanitized[key] = JSON.stringify(val);
            continue;
        }
        if (val === '') {
            if (knownDateFields.includes(key) || key.endsWith('Date') || key.endsWith('At') || key.endsWith('_at')) {
                sanitized[key] = null;
            }
        }
    }
    return sanitized;
};

// Generic CRUD helper
const createCrudService = <T>(url: string) => ({
    getAll: async (): Promise<T[]> => {
        try {
            const response = await fetchGetWithOfflineCache(url, { headers: getAuthHeaders() });
            if (!response.ok) {
                console.warn(`API returned status ${response.status} for ${url}`);
                return [];
            }
            const text = await response.text();
            if (!text || text.trim() === '') return [];
            let data;
            try {
                data = JSON.parse(text);
            } catch {
                return [];
            }
            if (Array.isArray(data)) return data;
            if (data && typeof data === 'object') {
                if (Array.isArray((data as any).data)) return (data as any).data;
                if (Array.isArray((data as any).items)) return (data as any).items;
                return [data] as T[];
            }
            return [];
        } catch (e) {
            console.warn(`Failed to fetch from ${url}:`, e);
            return [];
        }
    },
    create: async (item: Partial<T>): Promise<T> => {
        ensureOnline();
        const payload = sanitizePayload(item);
        const response = await fetch(url, {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify(payload),
        });
        return handleResponse(response);
    },
    update: async (item: Partial<T> & { id: number }): Promise<T> => {
        ensureOnline();
        const payload = sanitizePayload(item);
        const response = await fetch(url, {
            method: 'PUT',
            headers: getAuthHeaders(),
            body: JSON.stringify(payload),
        });
        return handleResponse(response);
    },
    delete: async (id: number): Promise<void> => {
        ensureOnline();
        const response = await fetch(url, {
            method: 'DELETE',
            headers: getAuthHeaders(),
            body: JSON.stringify({ id }),
        });
        return handleResponse(response);
    }
});

export const zeroCarDeliveryService = createCrudService<ZeroCarDelivery>(ZERO_CAR_DELIVERY_URL);
export const correctiveActionsService = createCrudService<CorrectiveAction>(CORRECTIVE_ACTIONS_URL);
export const leaveRequestsService = createCrudService<LeaveRequest>(LEAVE_REQUESTS_URL);
export const anonymousSuggestionsService = createCrudService<AnonymousFeedback>(ANONYMOUS_SUGGESTIONS_URL);
export const permissionsService = createCrudService<any>(PERMISSIONS_URL);

// --- Custom Role Definitions API Service (Pure API Endpoint, zero persistent browser data) ---

export const getCustomRolesFromApi = async (): Promise<UserRoleDefinition[]> => {
    try {
        const allRecords = await permissionsService.getAll();
        if (!Array.isArray(allRecords)) return [];

        const roleDefRecords = allRecords.filter((item: any) => isRoleDefinitionRecord(item));

        return roleDefRecords.map((item: any, idx: number) => {
            const cleanId =
                (item.roleId && String(item.roleId).trim()) ||
                (typeof item.username === 'string' && item.username.startsWith('__ROLE__:')
                    ? item.username.replace('__ROLE__:', '')
                    : `custom-role-${item.id || idx}`);
            return {
                id: cleanId,
                apiId: item.id,
                name: item.name || item.roleTitle || item.title || 'نقش سفارشی',
                code: item.code || item.roleCode || 'CUSTOM_ROLE',
                description: item.description || '',
                level: parseNumericLevel(item.level) ?? 4,
                color: item.color || 'indigo',
                department: item.department || undefined,
                parentRoleId: item.parentRoleId ?? null,
                isSystem: isTruthyFlag(item.isSystem),
                isRoleDefinition: true,
                permissions: parsePermissionsField(item.permissions),
                createdAt: item.createdAt || item.created_at || undefined,
                updatedAt: item.updatedAt || item.updated_at || undefined
            };
        });
    } catch (error) {
        console.warn('Failed to load custom roles from API:', error);
        return [];
    }
};

export const saveCustomRoleToApi = async (role: UserRoleDefinition): Promise<any> => {
    ensureOnline();
    const allRecords = await permissionsService.getAll();
    const existing = Array.isArray(allRecords) 
        ? allRecords.find((item: any) => 
            (role.apiId && item.id === role.apiId) ||
            (item.roleId && item.roleId === role.id) ||
            (item.username && item.username === `__ROLE__:${role.id}`)
          )
        : null;

    const payload = {
        username: `__ROLE__:${role.id}`,
        roleId: role.id,
        name: role.name,
        roleTitle: role.name,
        code: role.code,
        roleCode: role.code,
        description: role.description || '',
        level: Number(role.level) || 4,
        color: role.color || 'indigo',
        department: role.department || null,
        parentRoleId: role.parentRoleId ?? null,
        isSystem: 0,
        isRoleDefinition: 1,
        permissions: parsePermissionsField(role.permissions),
        updatedAt: new Date().toISOString()
    };

    if (existing && existing.id) {
        return await permissionsService.update({
            ...payload,
            id: existing.id
        });
    } else {
        return await permissionsService.create({
            ...payload,
            createdAt: new Date().toISOString()
        });
    }
};

export const deleteCustomRoleFromApi = async (roleId: string, apiId?: number): Promise<void> => {
    ensureOnline();
    if (apiId) {
        await permissionsService.delete(apiId);
        return;
    }
    const allRecords = await permissionsService.getAll();
    if (Array.isArray(allRecords)) {
        const existing = allRecords.find((item: any) => 
            (item.roleId && item.roleId === roleId) ||
            (item.username && item.username === `__ROLE__:${roleId}`)
        );
        if (existing && existing.id) {
            await permissionsService.delete(existing.id);
        }
    }
};
export const meetingMinutesService = createCrudService<MeetingMinute>(MEETING_MINUTES_URL);
export const adCampaignsService = createCrudService<AdCampaign>(AD_CAMPAIGNS_URL);
export const advertisementService = createCrudService<AdvertisementReport>(ADVERTISEMENT_URL);
export const usedCarsService = createCrudService<UsedCar>(USED_CARS_URL);

// --- Car Orders Normalizer & Service ---
const normalizeCarOrder = (order: any): CarOrder => {
    if (!order || typeof order !== 'object') return order;

    let experts: string[] = [];
    if (Array.isArray(order.carExperts)) {
        experts = order.carExperts;
    } else if (Array.isArray(order.car_experts)) {
        experts = order.car_experts;
    } else if (typeof order.carExperts === 'string' && order.carExperts.trim()) {
        try {
            const parsed = JSON.parse(order.carExperts);
            if (Array.isArray(parsed)) experts = parsed;
            else experts = order.carExperts.split('،').map((s: string) => s.trim()).filter(Boolean);
        } catch {
            experts = order.carExperts.split(',').map((s: string) => s.trim()).filter(Boolean);
        }
    } else if (typeof order.car_experts === 'string' && order.car_experts.trim()) {
        try {
            const parsed = JSON.parse(order.car_experts);
            if (Array.isArray(parsed)) experts = parsed;
            else experts = order.car_experts.split('،').map((s: string) => s.trim()).filter(Boolean);
        } catch {
            experts = order.car_experts.split(',').map((s: string) => s.trim()).filter(Boolean);
        }
    }

    const parseNum = (v: any) => {
        if (v === null || v === undefined || v === '') return undefined;
        const n = Number(v);
        return isNaN(n) ? undefined : n;
    };

    let partners: OrderPartner[] = [];
    if (Array.isArray(order.partners)) {
        partners = order.partners;
    } else if (Array.isArray(order.order_partners)) {
        partners = order.order_partners;
    } else if (typeof order.partners === 'string' && order.partners.trim()) {
        try {
            const parsed = JSON.parse(order.partners);
            if (Array.isArray(parsed)) partners = parsed;
        } catch {}
    } else if (typeof order.order_partners === 'string' && order.order_partners.trim()) {
        try {
            const parsed = JSON.parse(order.order_partners);
            if (Array.isArray(parsed)) partners = parsed;
        } catch {}
    }

    return {
        id: Number(order.id),
        trackingCode: order.trackingCode || order.tracking_code || '',
        buyerName: order.buyerName || order.buyer_name || '',
        buyerNationalId: order.buyerNationalId || order.buyer_national_id || '',
        buyerPhone: order.buyerPhone || order.buyer_phone || '',
        buyerCity: order.buyerCity || order.buyer_city || '',
        buyerAddress: order.buyerAddress || order.buyer_address || '',
        buyerPostalCode: order.buyerPostalCode || order.buyer_postal_code || order.buyerAddressPostalCode || '',
        carName: order.carName || order.car_name || '',
        conditionId: Number(order.conditionId || order.condition_id || 0),
        conditionSummary: order.conditionSummary || order.condition_summary || '',
        selectedColor: order.selectedColor || order.selected_color || '',
        proposedPrice: Number(order.proposedPrice || order.proposed_price || 0),
        userNotes: order.userNotes || order.user_notes || '',
        
        // Financial & Commission breakdown
        purchasePrice: parseNum(order.purchasePrice ?? order.purchase_price),
        sellingPrice: parseNum(order.sellingPrice ?? order.selling_price ?? order.proposedPrice ?? order.proposed_price),
        shippingCost: parseNum(order.shippingCost ?? order.shipping_cost),
        netCommission: parseNum(order.netCommission ?? order.net_commission),
        totalCommissionBonus: parseNum(order.totalCommissionBonus ?? order.total_commission_bonus),
        partnerCommissionShare: parseNum(order.partnerCommissionShare ?? order.partner_commission_share),

        // Seller & Warehouse
        sellerType: order.sellerType || order.seller_type || (order.deductFromStock ? 'COMPANY_WAREHOUSE' : 'OTHER'),
        sellerName: order.sellerName || order.seller_name || '',
        sellerPhone: order.sellerPhone || order.seller_phone || '',
        sellerNationalId: order.sellerNationalId || order.seller_national_id || '',
        sellerSheba: order.sellerSheba || order.seller_sheba || '',
        sellerCity: order.sellerCity || order.seller_city || '',
        sellerAddress: order.sellerAddress || order.seller_address || '',
        sellerNotes: order.sellerNotes || order.seller_notes || '',

        // Collaborating Partners
        partners: partners,

        carExperts: experts,
        expertIds: Array.isArray(order.expertIds) ? order.expertIds : [],
        adminNotes: order.adminNotes || order.admin_notes || '',
        finalPrice: parseNum(order.finalPrice ?? order.final_price),
        deliveryDeadline: order.deliveryDeadline || order.delivery_deadline || '',
        deductFromStock: order.deductFromStock === true || order.deductFromStock === 1 || order.deductFromStock === '1' || order.deduct_from_stock === 1 || order.deduct_from_stock === '1' || order.deduct_from_stock === true,
        status: order.status || 'PENDING_ADMIN',
        createdBy: order.createdBy || order.created_by || '',
        createdAt: order.createdAt || order.created_at || '',
        updatedAt: order.updatedAt || order.updated_at || '',
    };
};

const denormalizeCarOrder = (order: Partial<CarOrder>): any => {
    if (!order || typeof order !== 'object') return order;
    
    const expertsArray = Array.isArray(order.carExperts) ? [...order.carExperts] : [];
    const expertIdsArray = Array.isArray(order.expertIds) ? order.expertIds : [];
    const partnersArray = Array.isArray(order.partners) ? order.partners : [];
    const partnersJson = JSON.stringify(partnersArray);

    // Sync partners to expertsArray if expertsArray is empty for backward compatibility
    if (partnersArray.length > 0 && expertsArray.length === 0) {
        partnersArray.forEach(p => {
            expertsArray.push(`${p.name} (${p.side})`);
        });
    }

    const expertsJson = JSON.stringify(expertsArray);
    const expertIdsJson = JSON.stringify(expertIdsArray);

    const deductVal = order.deductFromStock === false || (order as any).deduct_from_stock === false ? 0 : 1;
    const finalPriceVal = order.finalPrice !== undefined && order.finalPrice !== null && !isNaN(Number(order.finalPrice)) 
        ? Number(order.finalPrice) 
        : null;
    const proposedPriceVal = Number(order.proposedPrice) || Number(order.sellingPrice) || 0;

    const result: any = {
        id: order.id ? Number(order.id) : undefined,
        trackingCode: order.trackingCode || null,
        tracking_code: order.trackingCode || null,
        buyerName: order.buyerName || '',
        buyer_name: order.buyerName || '',
        buyerNationalId: order.buyerNationalId || '',
        buyer_national_id: order.buyerNationalId || '',
        buyerPhone: order.buyerPhone || '',
        buyer_phone: order.buyerPhone || '',
        buyerCity: order.buyerCity || '',
        buyer_city: order.buyerCity || '',
        buyerAddress: order.buyerAddress || '',
        buyer_address: order.buyerAddress || '',
        buyerPostalCode: order.buyerPostalCode || '',
        buyer_postal_code: order.buyerPostalCode || '',
        carName: order.carName || '',
        car_name: order.carName || '',
        conditionId: order.conditionId ? Number(order.conditionId) : null,
        condition_id: order.conditionId ? Number(order.conditionId) : null,
        conditionSummary: order.conditionSummary || '',
        condition_summary: order.conditionSummary || '',
        selectedColor: order.selectedColor || '',
        selected_color: order.selectedColor || '',
        proposedPrice: proposedPriceVal,
        proposed_price: proposedPriceVal,
        userNotes: order.userNotes || '',
        user_notes: order.userNotes || '',

        // Financial & Commission breakdown
        purchasePrice: order.purchasePrice !== undefined ? Number(order.purchasePrice) : null,
        purchase_price: order.purchasePrice !== undefined ? Number(order.purchasePrice) : null,
        sellingPrice: order.sellingPrice !== undefined ? Number(order.sellingPrice) : proposedPriceVal,
        selling_price: order.sellingPrice !== undefined ? Number(order.sellingPrice) : proposedPriceVal,
        shippingCost: order.shippingCost !== undefined ? Number(order.shippingCost) : 0,
        shipping_cost: order.shippingCost !== undefined ? Number(order.shippingCost) : 0,
        netCommission: order.netCommission !== undefined ? Number(order.netCommission) : null,
        net_commission: order.netCommission !== undefined ? Number(order.netCommission) : null,
        totalCommissionBonus: order.totalCommissionBonus !== undefined ? Number(order.totalCommissionBonus) : null,
        total_commission_bonus: order.totalCommissionBonus !== undefined ? Number(order.totalCommissionBonus) : null,
        partnerCommissionShare: order.partnerCommissionShare !== undefined ? Number(order.partnerCommissionShare) : null,
        partner_commission_share: order.partnerCommissionShare !== undefined ? Number(order.partnerCommissionShare) : null,

        // Seller & Warehouse
        sellerType: order.sellerType || 'OTHER',
        seller_type: order.sellerType || 'OTHER',
        sellerName: order.sellerName || '',
        seller_name: order.sellerName || '',
        sellerPhone: order.sellerPhone || '',
        seller_phone: order.sellerPhone || '',
        sellerNationalId: order.sellerNationalId || '',
        seller_national_id: order.sellerNationalId || '',
        sellerSheba: order.sellerSheba || '',
        seller_sheba: order.sellerSheba || '',
        sellerCity: order.sellerCity || '',
        seller_city: order.sellerCity || '',
        sellerAddress: order.sellerAddress || '',
        seller_address: order.sellerAddress || '',
        sellerNotes: order.sellerNotes || '',
        seller_notes: order.sellerNotes || '',

        // Collaborating Partners
        partners: partnersJson,
        order_partners: partnersJson,

        carExperts: expertsJson,
        car_experts: expertsJson,
        expertIds: expertIdsJson,
        expert_ids: expertIdsJson,
        adminNotes: order.adminNotes || '',
        admin_notes: order.adminNotes || '',
        finalPrice: finalPriceVal,
        final_price: finalPriceVal,
        deliveryDeadline: order.deliveryDeadline || '',
        delivery_deadline: order.deliveryDeadline || '',
        deductFromStock: deductVal,
        deduct_from_stock: deductVal,
        status: order.status || 'PENDING_ADMIN',
        createdBy: order.createdBy || '',
        created_by: order.createdBy || '',
        createdAt: order.createdAt || null,
        created_at: order.createdAt || null,
        updatedAt: order.updatedAt || null,
        updated_at: order.updatedAt || null,
    };

    if (result.id === undefined) {
        delete result.id;
    }

    return result;
};

export const carOrdersService = {
    getAll: async (): Promise<CarOrder[]> => {
        const response = await fetchGetWithOfflineCache(CAR_ORDERS_URL, { headers: getAuthHeaders() });
        const data = await handleResponse(response);
        if (Array.isArray(data)) return data.map(normalizeCarOrder);
        if (data && typeof data === 'object') return [normalizeCarOrder(data)];
        return [];
    },
    getById: async (id: number): Promise<CarOrder | null> => {
        const response = await fetchGetWithOfflineCache(`${CAR_ORDERS_URL}/${id}`, { headers: getAuthHeaders() });
        const data = await handleResponse(response);
        return data ? normalizeCarOrder(data) : null;
    },
    create: async (item: Partial<CarOrder>): Promise<CarOrder> => {
        ensureOnline();
        const payload = sanitizePayload(denormalizeCarOrder(item));
        const response = await fetch(CAR_ORDERS_URL, {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify(payload),
        });
        const resData = await handleResponse(response);
        return resData ? normalizeCarOrder(resData) : (item as CarOrder);
    },
    update: async (item: Partial<CarOrder> & { id: number }): Promise<CarOrder> => {
        ensureOnline();
        const payload = sanitizePayload(denormalizeCarOrder(item));
        const response = await fetch(CAR_ORDERS_URL, {
            method: 'PUT',
            headers: getAuthHeaders(),
            body: JSON.stringify(payload),
        });
        const resData = await handleResponse(response);
        return resData ? normalizeCarOrder(resData) : (item as CarOrder);
    },
    delete: async (id: number): Promise<void> => {
        ensureOnline();
        const response = await fetch(CAR_ORDERS_URL, {
            method: 'DELETE',
            headers: getAuthHeaders(),
            body: JSON.stringify({ id }),
        });
        return handleResponse(response);
    }
};

export const overtimeService = createCrudService<OvertimeRequest>(OVERTIME_URL);
export const salaryAdvanceService = createCrudService<SalaryAdvanceRequest>(SALARY_ADVANCE_URL);

// New method for uploading Excel
export const importZeroCarDeliveryExcel = async (file: File): Promise<any> => {
    ensureOnline();
    const formData = new FormData();
    formData.append('file', file);

    const token = localStorage.getItem('authToken') || sessionStorage.getItem('authToken');
    const headers: HeadersInit = {};
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }
    // Do NOT set Content-Type header for FormData, browser does it with boundary

    const response = await fetch(`${API_BASE_URL}/ZeroCarDelivery/import`, {
        method: 'POST',
        headers: headers,
        body: formData,
    });
    return handleResponse(response);
};

// My Profile Service
export const getMyProfile = async (): Promise<MyProfile | {}> => {
    const userId = localStorage.getItem('userId') || sessionStorage.getItem('userId');
    if (!userId) {
        console.warn("User ID not found, cannot fetch profile.");
        return {};
    }

    try {
        const response = await fetch(MY_PROFILE_URL, {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify({ id: Number(userId) })
        });
        
        const data = await handleResponse(response);
        
        if (!data) return {};
        
        const profileObj: MyProfile = Array.isArray(data) ? (data.length > 0 ? data[0] : {}) : data;
        
        if (profileObj && profileObj.username) {
            const usernameKey = profileObj.username.trim().toLowerCase();
            const activity = getUserActivityInfo(usernameKey);
            if (activity) {
                if (!profileObj.last_login && activity.lastLogin) {
                    profileObj.last_login = activity.lastLogin;
                }
                profileObj.last_activity = activity.lastActivity || new Date().toISOString();
                profileObj.last_activity_action = activity.lastActivityAction || 'مشاهده پروفایل';
            } else {
                profileObj.last_activity = new Date().toISOString();
                profileObj.last_activity_action = 'مشاهده پروفایل';
            }
            if (!profileObj.last_login) {
                profileObj.last_login = profileObj.last_update || profileObj.register_time || new Date().toISOString();
            }
            if (!profileObj.register_time) {
                profileObj.register_time = profileObj.last_update || new Date().toISOString();
            }
        }
        
        if (profileObj && 'id' in profileObj && profileObj.id) {
            saveCachedProfile(profileObj);
        }
        return profileObj;
    } catch (error) {
        const cached = loadCachedProfile(userId);
        if (cached) {
            notifyOfflineCacheUsed('__my_profile__', Date.now());
            return cached;
        }
        console.warn("Could not fetch user profile, proceeding without it:", error);
        return {};
    }
};

export const updateMyProfile = async (profile: Partial<MyProfile>): Promise<MyProfile> => {
    ensureOnline();
    const userId = localStorage.getItem('userId') || sessionStorage.getItem('userId');
    if (!userId) {
        throw new Error("User ID not found");
    }
    
    const payload = { ...profile, id: Number(userId) };
    
    const response = await fetch(MY_PROFILE_URL, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
    });
    recordUserActivity('بروزرسانی مشخصات پروفایل');
    return handleResponse(response);
};

export const getUserProfileById = async (userId: number): Promise<MyProfile | null> => {
    try {
        const response = await fetch(MY_PROFILE_URL, {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify({ id: userId })
        });
        const data = await handleResponse(response);
        let profileObj: MyProfile | null = null;
        if (Array.isArray(data) && data.length > 0) profileObj = data[0];
        else if (data && typeof data === 'object') profileObj = data as MyProfile;

        if (profileObj && profileObj.username) {
            const usernameKey = profileObj.username.trim().toLowerCase();
            const activity = getUserActivityInfo(usernameKey);
            if (activity) {
                if (!profileObj.last_login && activity.lastLogin) {
                    profileObj.last_login = activity.lastLogin;
                }
                profileObj.last_activity = activity.lastActivity || profileObj.last_update;
                profileObj.last_activity_action = activity.lastActivityAction;
            }
        }
        return profileObj;
    } catch (error) {
        console.error(`Failed to fetch profile for user ${userId}:`, error);
        return null;
    }
};

export const updateUserProfileAsAdmin = async (userId: number, profile: Partial<MyProfile>): Promise<MyProfile> => {
    ensureOnline();
    const payload = { ...profile, id: userId };
    const response = await fetch(MY_PROFILE_URL, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
    });
    return handleResponse(response);
};

// --- Notification Center ---

let memoryMessageTemplates: MessageTemplate[] = [];
let memoryNotificationLogs: NotificationLog[] = [];

const getStoredTemplates = (): MessageTemplate[] => {
    return memoryMessageTemplates;
};

const getStoredLogs = (): NotificationLog[] => {
    return memoryNotificationLogs;
};

export const getNotificationLogs = async (): Promise<NotificationLog[]> => {
    return new Promise((resolve) => {
        setTimeout(() => {
            resolve(getStoredLogs());
        }, 500);
    });
};

export const sendNotification = async (type: 'WHATSAPP' | 'SMS' | 'BALE', recipientNumber: string, recipientName: string, message: string, botId?: number): Promise<void> => {
    // We try to use the real WhatsApp API for WhatsApp messages if configured
    if (type === 'WHATSAPP') {
        try {
            await sendMessage(recipientNumber, message);
        } catch (error) {
            console.error("Real send failed, logging as failed.");
            // Proceed to log it as failed or just log it
        }
    } else if (type === 'BALE') {
        try {
            await sendBaleMessage(recipientNumber, message, botId || 1941315571);
        } catch (error) {
            console.error("Real Bale send failed:", error);
            throw error;
        }
    }

    const newLog: NotificationLog = {
        id: `LOG-${Date.now()}`,
        type,
        recipientName,
        recipientNumber,
        message,
        status: 'SENT', // Optimistic success
        sentAt: new Date().toLocaleString('fa-IR'),
        sender: 'سیستم' // Could be current user
    };

    const logs = getStoredLogs();
    logs.unshift(newLog);
    memoryNotificationLogs = logs;
    
    return Promise.resolve();
};

export const getMessageTemplates = async (): Promise<MessageTemplate[]> => {
    return new Promise((resolve) => {
        setTimeout(() => {
            resolve(getStoredTemplates());
        }, 300);
    });
};

export const saveMessageTemplate = async (template: Omit<MessageTemplate, 'id' | 'createdAt'>): Promise<MessageTemplate> => {
    const newTemplate: MessageTemplate = {
        ...template,
        id: `TMP-${Date.now()}`,
        createdAt: new Date().toLocaleDateString('fa-IR')
    };
    
    const templates = getStoredTemplates();
    templates.push(newTemplate);
    memoryMessageTemplates = templates;
    
    return Promise.resolve(newTemplate);
};

export const deleteMessageTemplate = async (id: string): Promise<void> => {
    const templates = getStoredTemplates();
    const filtered = templates.filter(t => t.id !== id);
    memoryMessageTemplates = filtered;
    return Promise.resolve();
};

// --- CRM Call Logs Server Endpoints ---
export const getCallLogs = async (operatorNumber?: string, customerNumber?: string): Promise<CrmCallLog[]> => {
    try {
        const params = new URLSearchParams();
        if (operatorNumber && operatorNumber !== 'ALL') {
            params.set('operator', operatorNumber);
        }
        if (customerNumber && customerNumber.trim()) {
            params.set('number', customerNumber.trim());
        }
        const qs = params.toString();
        const url = qs ? `${API_BASE_URL}/callLogs?${qs}` : `${API_BASE_URL}/callLogs`;
        const response = await fetchGetWithOfflineCache(url, { headers: getAuthHeaders() }, 30000);
        const data = await handleResponse(response);
        let rawList: any[] = [];
        if (Array.isArray(data)) {
            rawList = data;
        } else if (data && Array.isArray(data.data)) {
            rawList = data.data;
        } else if (data && Array.isArray(data.items)) {
            rawList = data.items;
        } else if (data && Array.isArray(data.logs)) {
            rawList = data.logs;
        } else if (data && Array.isArray(data.calls)) {
            rawList = data.calls;
        }
        return rawList.filter((item) => item && typeof item === 'object' && Object.keys(item).length > 0);
    } catch (e) {
        console.warn("Failed to fetch CRM call logs:", e);
        return [];
    }
};

export const getCallLogsByCustomerNumber = async (_customerNumber: string): Promise<CrmCallLog[]> => {
    return [];
};

/**
 * Normalizes phone number to international Iranian standard format without leading '+' or '0'
 * Example: 09153090724 -> 989153090724, 9153090724 -> 989153090724
 */
export const normalizeToTelephonyNumber = (phone: string): string => {
    if (!phone) return '';
    // Convert Persian and Arabic digits to English digits
    let str = String(phone).trim()
        .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString())
        .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString());
    
    let clean = str.replace(/\D/g, '');
    if (!clean) return '';
    
    if (clean.startsWith('0098')) {
        clean = clean.substring(2);
    } else if (clean.startsWith('098')) {
        clean = clean.substring(1);
    } else if (clean.startsWith('09')) {
        clean = '98' + clean.substring(1);
    } else if (clean.startsWith('9') && clean.length === 10) {
        clean = '98' + clean;
    } else if (!clean.startsWith('98') && clean.startsWith('9')) {
        clean = '98' + clean;
    }
    return clean;
};

/**
 * Fetches VoIP / PBX Call Logs for a specific customer phone number
 * Endpoint: /api/proxy/callLogs?number=...
 */
export const getTelephonyCallLogs = async (phoneNumber: string): Promise<TelephonyCallLog[]> => {
    const normalized = normalizeToTelephonyNumber(phoneNumber);
    if (!normalized) return [];
    
    try {
        const url = `${API_BASE_URL}/callLogs?number=${encodeURIComponent(normalized)}`;
        const response = await fetchWithTimeout(url, { headers: getAuthHeaders() }, 30000);
        const data = await handleResponse(response);
        if (Array.isArray(data)) {
            // If response is [ {} ] or empty, return []
            if (data.length === 1 && data[0] && Object.keys(data[0]).length === 0) {
                return [];
            }
            return data as TelephonyCallLog[];
        }
        if (data && Array.isArray(data.data)) {
            if (data.data.length === 1 && data.data[0] && Object.keys(data.data[0]).length === 0) {
                return [];
            }
            return data.data;
        }
        return [];
    } catch (e) {
        console.warn("Failed to fetch telephony VoIP call logs:", e);
        return [];
    }
};

/**
 * Batch-fetches VoIP call logs for up to 150 customer numbers in a single SQL query.
 */
export const getTelephonyCallLogsBatch = async (
    phoneNumbers: string[]
): Promise<Record<string, TelephonyCallLog[]>> => {
    const normalizedList = Array.from(
        new Set(
            phoneNumbers
                .map((p) => normalizeToTelephonyNumber(p))
                .filter((p) => p.length >= 7)
        )
    );
    if (normalizedList.length === 0) return {};

    try {
        const res = await fetchWithTimeout(
            `${API_BASE_URL}/callLogs/batch`,
            {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ numbers: normalizedList }),
            },
            30000
        );
        if (res.ok) {
            const data = await res.json();
            if (data && typeof data.byPhone10 === 'object' && data.byPhone10) {
                return data.byPhone10 as Record<string, TelephonyCallLog[]>;
            }
        }
    } catch (e) {
        console.warn("Batch VoIP fetch failed, falling back to single requests:", e);
    }

    // Fallback for compatibility
    const fallbackMap: Record<string, TelephonyCallLog[]> = {};
    const CHUNK = 5;
    for (let i = 0; i < normalizedList.length; i += CHUNK) {
        const chunk = normalizedList.slice(i, i + CHUNK);
        const settled = await Promise.allSettled(
            chunk.map(async (num) => {
                const logs = await getTelephonyCallLogs(num);
                const digits = num.replace(/\D/g, '');
                const p10 = digits.length >= 10 ? digits.slice(-10) : digits;
                return { p10, logs };
            })
        );
        for (const s of settled) {
            if (s.status === 'fulfilled' && s.value.p10) {
                fallbackMap[s.value.p10] = s.value.logs;
            }
        }
    }
    return fallbackMap;
};

export interface ServerReportsOverview {
    generatedAt: string;
    totals: {
        contacts: number;
        todayRegistrations?: number;
        callLogs: number;
        answeredCalls: number;
        unansweredCalls: number;
        meetings: number;
        orders: number;
        journals: number;
        surveyJournalCount?: number;
        surveyResponses: number;
        surveyAvgScore: number;
    };
    byStatus: Array<{ label: string; count: number }>;
    byProvince: Array<{ label: string; count: number }>;
    byReference: Array<{ label: string; count: number }>;
    byCarModel: Array<{ label: string; count: number }>;
    meetingsByStage?: Array<{ label: string; count: number }>;
    ordersByStatus?: Array<{ label: string; count: number }>;
    dailyRegistrations?: Array<{ date: string; count: number }>;
}

export const getReportsOverview = async (forceRefresh = false): Promise<ServerReportsOverview | null> => {
    try {
        const url = `${API_BASE_URL}/reports/overview${forceRefresh ? '?refresh=1' : ''}`;
        const response = forceRefresh
            ? await fetchWithTimeout(url, { headers: getAuthHeaders() }, 25000)
            : await fetchGetWithOfflineCache(url, { headers: getAuthHeaders() }, 25000);
        const data = await handleResponse(response);
        return data && data.totals ? (data as ServerReportsOverview) : null;
    } catch {
        return null;
    }
};

export interface ServerVoipSummary {
    generatedAt: string;
    totals: {
        totalLegs: number;
        totalCalls: number;
        answeredCalls: number;
        unansweredCalls: number;
        inboundCalls: number;
        outboundCalls: number;
        totalTalkSeconds: number;
        avgTalkSeconds: number;
        avgWaitSeconds: number;
        workingHoursCalls: number;
        offHoursCalls: number;
        latestCallAt: string | null;
    };
    byResponder: Array<{
        agent: string;
        totalCalls: number;
        answeredCount: number;
        unansweredCount: number;
        inboundCount: number;
        outboundCount: number;
        totalTalkSeconds: number;
        avgTalkSeconds: number;
        avgWaitSeconds: number;
        lastCallAt: string | null;
    }>;
    hourly: Array<{ hour: number; total: number; answered: number; unanswered: number; inbound: number; outbound: number }>;
    dailyTrend: Array<{ date: string; total: number; answered: number; unanswered: number; inbound: number; outbound: number }>;
    topCustomers: Array<{
        phone: string;
        totalAttempts: number;
        answeredCount: number;
        unansweredCount: number;
        totalTalkSeconds: number;
        lastCallAt: string | null;
    }>;
}

export const getVoipSummary = async (
    options?: { dateFrom?: string; dateTo?: string; forceRefresh?: boolean }
): Promise<ServerVoipSummary | null> => {
    try {
        const params = new URLSearchParams();
        if (options?.dateFrom) params.set('dateFrom', options.dateFrom);
        if (options?.dateTo) params.set('dateTo', options.dateTo);
        if (options?.forceRefresh) params.set('refresh', '1');
        const qs = params.toString();
        const url = `${API_BASE_URL}/reports/voip-summary${qs ? `?${qs}` : ''}`;
        const response = options?.forceRefresh
            ? await fetchWithTimeout(url, { headers: getAuthHeaders() }, 35000)
            : await fetchGetWithOfflineCache(url, { headers: getAuthHeaders() }, 35000);
        const data = await handleResponse(response);
        return data && data.totals ? (data as ServerVoipSummary) : null;
    } catch {
        return null;
    }
};

export interface ServerUnansweredCallsReport {
    generatedAt: string;
    totals: {
        totalCalls: number;
        answered: number;
        unanswered: number;
        inboundUnanswered: number;
        outboundUnanswered: number;
        workingHoursUnanswered: number;
        offHoursUnanswered: number;
        beforeWorkUnanswered: number;
        afterWorkUnanswered: number;
        avgWaitSec: number;
    };
    hourly: Array<{ hour: number; total: number; inbound: number; outbound: number }>;
    topPhones: Array<{ phone: string; unansweredCount: number; avgWaitSec: number; lastCallAt: string | null }>;
    recentCalls: any[];
}

export const getUnansweredCallsReport = async (
    options?: { dateFrom?: string; dateTo?: string; limit?: number; forceRefresh?: boolean }
): Promise<ServerUnansweredCallsReport | null> => {
    try {
        const params = new URLSearchParams();
        if (options?.dateFrom) params.set('dateFrom', options.dateFrom);
        if (options?.dateTo) params.set('dateTo', options.dateTo);
        if (options?.limit) params.set('limit', String(options.limit));
        if (options?.forceRefresh) params.set('refresh', '1');
        const qs = params.toString();
        const url = `${API_BASE_URL}/reports/unanswered-calls${qs ? `?${qs}` : ''}`;
        const response = options?.forceRefresh
            ? await fetchWithTimeout(url, { headers: getAuthHeaders() }, 35000)
            : await fetchGetWithOfflineCache(url, { headers: getAuthHeaders() }, 35000);
        const data = await handleResponse(response);
        return data && data.totals ? (data as ServerUnansweredCallsReport) : null;
    } catch {
        return null;
    }
};

export interface ServerMeetingsSummary {
    generatedAt: string;
    total: number;
    byStage: Array<{ label: string; count: number }>;
    byAgent: Array<{ label: string; count: number }>;
}

export const getMeetingsSummary = async (
    options?: { dateFrom?: string; dateTo?: string; forceRefresh?: boolean }
): Promise<ServerMeetingsSummary | null> => {
    try {
        const params = new URLSearchParams();
        if (options?.dateFrom) params.set('dateFrom', options.dateFrom);
        if (options?.dateTo) params.set('dateTo', options.dateTo);
        if (options?.forceRefresh) params.set('refresh', '1');
        const qs = params.toString();
        const url = `${API_BASE_URL}/reports/meetings-summary${qs ? `?${qs}` : ''}`;
        const response = options?.forceRefresh
            ? await fetchWithTimeout(url, { headers: getAuthHeaders() }, 25000)
            : await fetchGetWithOfflineCache(url, { headers: getAuthHeaders() }, 25000);
        const data = await handleResponse(response);
        return data && typeof data.total === 'number' ? (data as ServerMeetingsSummary) : null;
    } catch {
        return null;
    }
};

export const createCallLog = async (log: Omit<CrmCallLog, 'id'> & { id?: string }): Promise<CrmCallLog> => {
    if (log.userId) {
        try {
            await registerCrmActivity(Number(log.userId), log.agentName, log.agentName);
        } catch (e) {}
    }
    return {
        id: log.id || `LOG-${Date.now()}`,
        userId: log.userId,
        customerName: log.customerName || '',
        customerNumber: log.customerNumber || '',
        callType: log.callType || 'OUTBOUND',
        callStatus: log.callStatus || 'SUCCESSFUL',
        duration: log.duration || 0,
        agentName: log.agentName || 'کاربر سیستم',
        notes: log.notes || '',
        timestamp: log.timestamp || new Date().toLocaleString('fa-IR')
    };
};

export const updateCallLog = async (log: CrmCallLog): Promise<CrmCallLog> => {
    return log;
};

// --- CRM Meetings ---
const CRM_MEETINGS_URL = `${API_BASE_URL}/crmMeetings`;

export const getCrmMeetings = async (customerId?: string | number): Promise<CrmMeeting[]> => {
    let url = CRM_MEETINGS_URL;
    if (customerId !== undefined && customerId !== null && customerId !== '' && customerId !== 0) {
        url += `?customer_id=${encodeURIComponent(String(customerId).trim())}`;
    }
    const response = await fetchGetWithOfflineCache(url, { headers: getAuthHeaders() }, 30000);
    const data = await handleResponse(response);
    if (!Array.isArray(data)) return [];
    return data.map((item: any) => ({
        id: item.id,
        userId: item.customer_id !== undefined ? Number(item.customer_id) : (item.userId !== undefined ? Number(item.userId) : 0),
        customerName: item.customer_name || item.customerName || 'مشتری',
        customerNumber: item.customer_phone || item.customer_number || item.customerNumber || '',
        stage: item.meeting_stage || item.stage || 'دعوت',
        meetingDate: item.meeting_date || item.meetingDate || '',
        meetingTime: item.meeting_time || item.meetingTime || '',
        meetingLocation: item.location || item.meetingLocation || '',
        meetingResult: item.result_notes || item.meetingResult || '',
        agentName: item.agent_name || item.agentName || 'کاربر سیستم',
        createdAt: item.created_at || item.createdAt || ''
    }));
};

export const getCrmMeetingsByCustomerId = async (customerId: string | number): Promise<CrmMeeting[]> => {
    return getCrmMeetings(customerId);
};

export const createCrmMeeting = async (meeting: Omit<CrmMeeting, 'id'> & { id?: string | number }): Promise<CrmMeeting> => {
    ensureOnline();
    
    // Map to the webhook API structure
    const payload = {
        customer_id: meeting.userId,
        agent_name: meeting.agentName,
        meeting_stage: meeting.stage,
        meeting_date: meeting.meetingDate,
        meeting_time: meeting.meetingTime,
        location: meeting.meetingLocation,
        result_notes: meeting.meetingResult || '',
        // Include camelCase just in case
        userId: meeting.userId,
        customerName: meeting.customerName,
        customerNumber: meeting.customerNumber,
        stage: meeting.stage,
        meetingDate: meeting.meetingDate,
        meetingTime: meeting.meetingTime,
        meetingLocation: meeting.meetingLocation,
        meetingResult: meeting.meetingResult || '',
        agentName: meeting.agentName
    };

    const response = await fetch(CRM_MEETINGS_URL, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
    });
    const result = await handleResponse(response);
    
    // Map response back to camelCase
    const mapped: CrmMeeting = {
        id: result.id,
        userId: result.customer_id !== undefined ? Number(result.customer_id) : (result.userId !== undefined ? Number(result.userId) : meeting.userId),
        customerName: result.customer_name || result.customerName || meeting.customerName || 'مشتری',
        customerNumber: result.customer_phone || result.customer_number || result.customerNumber || meeting.customerNumber || '',
        stage: result.meeting_stage || result.stage || meeting.stage,
        meetingDate: result.meeting_date || result.meetingDate || meeting.meetingDate,
        meetingTime: result.meeting_time || result.meetingTime || meeting.meetingTime,
        meetingLocation: result.location || result.meetingLocation || meeting.meetingLocation,
        meetingResult: result.result_notes || result.meetingResult || meeting.meetingResult,
        agentName: result.agent_name || result.agentName || meeting.agentName,
        createdAt: result.created_at || result.createdAt || ''
    };

    // Register lock/activity on local Express server if userId exists
    if (meeting.userId) {
        try {
            await registerCrmActivity(Number(meeting.userId), meeting.agentName, meeting.agentName);
        } catch (e) {
            console.warn("Failed to register CRM activity for meeting:", e);
        }
    }
    
    return mapped;
};

export const updateCrmMeeting = async (meeting: CrmMeeting): Promise<CrmMeeting> => {
    ensureOnline();

    // Map to the webhook API structure
    const payload = {
        id: meeting.id,
        customer_id: meeting.userId,
        agent_name: meeting.agentName,
        meeting_stage: meeting.stage,
        meeting_date: meeting.meetingDate,
        meeting_time: meeting.meetingTime,
        location: meeting.meetingLocation,
        result_notes: meeting.meetingResult || '',
        // Include camelCase just in case
        userId: meeting.userId,
        customerName: meeting.customerName,
        customerNumber: meeting.customerNumber,
        stage: meeting.stage,
        meetingDate: meeting.meetingDate,
        meetingTime: meeting.meetingTime,
        meetingLocation: meeting.meetingLocation,
        meetingResult: meeting.meetingResult || '',
        agentName: meeting.agentName
    };

    const response = await fetch(CRM_MEETINGS_URL, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
    });
    const result = await handleResponse(response);
    
    // Map response back to camelCase
    return {
        id: result.id,
        userId: result.customer_id !== undefined ? Number(result.customer_id) : (result.userId !== undefined ? Number(result.userId) : meeting.userId),
        customerName: result.customer_name || result.customerName || meeting.customerName || 'مشتری',
        customerNumber: result.customer_phone || result.customer_number || result.customerNumber || meeting.customerNumber || '',
        stage: result.meeting_stage || result.stage || meeting.stage,
        meetingDate: result.meeting_date || result.meetingDate || meeting.meetingDate,
        meetingTime: result.meeting_time || result.meetingTime || meeting.meetingTime,
        meetingLocation: result.location || result.meetingLocation || meeting.meetingLocation,
        meetingResult: result.result_notes || result.meetingResult || meeting.meetingResult,
        agentName: result.agent_name || result.agentName || meeting.agentName,
        createdAt: result.created_at || result.createdAt || ''
    };
};

// --- CRM Live Status & Locks ---

export interface CrmStatusResponse {
    activeViews: Array<{
        leadId: number;
        username: string;
        fullName: string;
        isEditing: boolean;
        lastActive: number;
    }>;
    locks: Array<{
        leadId: number;
        username: string;
        fullName: string;
        timestamp: number;
    }>;
}

// CRM status and heartbeat endpoints completely removed to prevent excessive server requests
export const getCrmStatus = async (): Promise<CrmStatusResponse> => {
    return { activeViews: [], locks: [] };
};

export const sendCrmHeartbeat = async (_leadId?: number, _username?: string, _fullName?: string, _isEditing?: boolean): Promise<void> => {
    // No-op: Completely removed to eliminate excessive server requests
};

export const registerCrmActivity = async (leadId: number, username: string, fullName: string): Promise<void> => {
    await fetch(`${CRM_URL}/activity`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify({ leadId, username, fullName }),
    });
};

export const clearCrmLock = async (leadId: number): Promise<void> => {
    await fetch(`${CRM_URL}/clear-lock`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify({ leadId }),
    });
};

export const clearAllCrmLocks = async (): Promise<void> => {
    await fetch(`${CRM_URL}/clear-all-locks`, {
        method: 'POST',
        headers: getAuthHeaders(),
    });
};

// --- Collaboration Showrooms Services ---
export const COLLAB_WEBHOOK_URL = `${API_BASE_URL}/collabration`;

export const getCollaborations = async (): Promise<CollaborationShowroom[]> => {
    try {
        const response = await fetchGetWithOfflineCache(COLLAB_WEBHOOK_URL, {
            headers: getAuthHeaders()
        });
        const data = await handleResponse(response);
        if (Array.isArray(data)) return data;
        if (data && Array.isArray(data.data)) return data.data;
        if (data && Array.isArray(data.items)) return data.items;
        return [];
    } catch (e) {
        return [];
    }
};

export const createCollaboration = async (payload: Omit<CollaborationShowroom, 'id'>): Promise<CollaborationShowroom> => {
    ensureOnline();
    const response = await fetch(COLLAB_WEBHOOK_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify(payload)
    });
    return handleResponse(response);
};

export const updateCollaboration = async (id: string | number, payload: Partial<CollaborationShowroom>): Promise<CollaborationShowroom> => {
    ensureOnline();
    const response = await fetch(COLLAB_WEBHOOK_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify({ id, ...payload })
    });
    return handleResponse(response);
};

export const deleteCollaboration = async (id: string | number): Promise<void> => {
    ensureOnline();
    const response = await fetch(COLLAB_WEBHOOK_URL, {
        method: 'DELETE',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify({ id })
    });
    return handleResponse(response);
};

// --- Collaboration Cars / Partner Inventory Services ---
export const COLLAB_CAR_LIST_WEBHOOK_URL = `${API_BASE_URL}/collabration-car-list`;

export const getCollabCars = async (): Promise<CollaborationCar[]> => {
    try {
        const response = await fetchGetWithOfflineCache(COLLAB_CAR_LIST_WEBHOOK_URL, {
            headers: getAuthHeaders()
        });
        const data = await handleResponse(response);
        if (Array.isArray(data)) return data;
        if (data && Array.isArray(data.data)) return data.data;
        if (data && Array.isArray(data.items)) return data.items;
        return [];
    } catch (e) {
        return [];
    }
};

export const createCollabCar = async (payload: Omit<CollaborationCar, 'id'>): Promise<CollaborationCar> => {
    ensureOnline();
    const response = await fetch(COLLAB_CAR_LIST_WEBHOOK_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify(payload)
    });
    return handleResponse(response);
};

export const updateCollabCar = async (id: string | number, payload: Partial<CollaborationCar>): Promise<CollaborationCar> => {
    ensureOnline();
    const response = await fetch(COLLAB_CAR_LIST_WEBHOOK_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify({ id, ...payload })
    });
    return handleResponse(response);
};

export const deleteCollabCar = async (id: string | number): Promise<void> => {
    ensureOnline();
    const response = await fetch(COLLAB_CAR_LIST_WEBHOOK_URL, {
        method: 'DELETE',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify({ id })
    });
    return handleResponse(response);
};

// --- Storage Center Services (سامانه استاندارد مدیریت انبار و گردش کالا - اتصال مستقیم API) ---
export const STORAGE_WEBHOOK_URL = `${API_BASE_URL}/storage-center`;
export const STORAGE_TRANSACTIONS_WEBHOOK_URL = `${API_BASE_URL}/storage-transactions`;

// Helper to get current Gregorian datetime (e.g. "2026-10-13 14:30")
export const getNowGregorianDateTime = (): string => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
};

export const getTodayGregorianDate = (): string => {
    return new Date().toISOString().split('T')[0];
};

/**
 * Get all storage inventory and stock movements directly from API (GET)
 * Strictly connects to webhook API - avoids offline mock data.
 */
export const getStorageData = async (): Promise<{ items: StorageItem[]; transactions: StockTransaction[] }> => {
    // Clean up any legacy offline caches if present
    try {
        localStorage.removeItem('hk_storage_center_items_v2');
        localStorage.removeItem('hk_storage_center_transactions_v2');
        localStorage.removeItem('hk_storage_items');
        localStorage.removeItem('hk_storage_transactions');
    } catch {
        // ignore
    }

    let items: StorageItem[] = [];
    let transactions: StockTransaction[] = [];

    // 1. Fetch items from STORAGE_WEBHOOK_URL
    try {
        const response = await fetchGetWithOfflineCache(STORAGE_WEBHOOK_URL, {
            headers: {
                'Accept': 'application/json',
                ...getAuthHeaders()
            }
        });
        const data = await handleResponse(response);
        if (Array.isArray(data)) {
            items = data;
        } else if (data && typeof data === 'object') {
            if (Array.isArray(data.items)) items = data.items;
            else if (Array.isArray(data.data)) items = data.data;
            if (Array.isArray(data.transactions)) transactions = data.transactions;
        }
    } catch (e) {
        console.warn('Error fetching storage items:', e);
    }

    // 2. Fetch transactions from STORAGE_TRANSACTIONS_WEBHOOK_URL
    try {
        const resTx = await fetchGetWithOfflineCache(STORAGE_TRANSACTIONS_WEBHOOK_URL, {
            headers: {
                'Accept': 'application/json',
                ...getAuthHeaders()
            }
        });
        const dataTx = await handleResponse(resTx);
        if (Array.isArray(dataTx)) {
            transactions = dataTx;
        } else if (dataTx && typeof dataTx === 'object') {
            if (Array.isArray(dataTx.transactions)) transactions = dataTx.transactions;
            else if (Array.isArray(dataTx.data)) transactions = dataTx.data;
            else if (Array.isArray(dataTx.logs)) transactions = dataTx.logs;
            else if (Array.isArray(dataTx.movements)) transactions = dataTx.movements;
            else if (Array.isArray(dataTx.history)) transactions = dataTx.history;
        }
    } catch (e) {
        console.warn('Error fetching storage transactions:', e);
    }

    // Normalize items with Gregorian dates and numeric fields
    items = items.map(it => ({
        ...it,
        quantity: Number(it.quantity) || 0,
        minStock: Number(it.minStock) || 0,
        unitPrice: Number(it.unitPrice) || 0,
        lastRestockDate: it.lastRestockDate ? String(it.lastRestockDate).replace(/\//g, '-') : undefined
    }));

    transactions = transactions.map(tx => ({
        ...tx,
        quantity: Number(tx.quantity || tx.transactionQuantity) || 0,
        previousStock: tx.previousStock !== undefined ? Number(tx.previousStock) : undefined,
        newStock: tx.newStock !== undefined ? Number(tx.newStock) : undefined,
        unitPrice: tx.unitPrice !== undefined ? Number(tx.unitPrice) : undefined,
        totalPrice: tx.totalPrice !== undefined ? Number(tx.totalPrice) : undefined
    }));

    return { items, transactions };
};

export const getStorageItems = async (): Promise<StorageItem[]> => {
    const data = await getStorageData();
    return data.items;
};

/**
 * Create a new storage item directly via API (POST)
 */
export const createStorageItem = async (payload: Omit<StorageItem, 'id'> & { id?: string | number }): Promise<StorageItem> => {
    ensureOnline();
    const itemData: StorageItem = {
        ...payload,
        id: payload.id || `ITM-${Date.now().toString().slice(-6)}`,
        quantity: Number(payload.quantity) || 0,
        minStock: Number(payload.minStock) || 0,
        unitPrice: Number(payload.unitPrice) || 0,
        lastRestockDate: payload.lastRestockDate || getTodayGregorianDate(),
        createdAt: getNowGregorianDateTime()
    };

    const response = await fetch(STORAGE_WEBHOOK_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify({
            action: 'CREATE_ITEM',
            ...itemData
        })
    });

    const res = await handleResponse(response);
    if (res && typeof res === 'object' && res.id) {
        return res as StorageItem;
    }
    return itemData;
};

/**
 * Update an existing storage item directly via API (PUT)
 */
export const updateStorageItem = async (id: string | number, payload: Partial<StorageItem>): Promise<StorageItem> => {
    ensureOnline();
    const updatePayload = {
        id,
        action: 'UPDATE_ITEM',
        ...payload,
        updatedAt: getNowGregorianDateTime()
    };

    const response = await fetch(STORAGE_WEBHOOK_URL, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify(updatePayload)
    });

    const res = await handleResponse(response);
    if (res && typeof res === 'object') {
        return { ...(updatePayload as any), ...res };
    }
    return updatePayload as StorageItem;
};

/**
 * Delete a storage item directly via API (DELETE)
 */
export const deleteStorageItem = async (id: string | number): Promise<void> => {
    ensureOnline();
    const response = await fetch(STORAGE_WEBHOOK_URL, {
        method: 'DELETE',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify({
            id,
            action: 'DELETE_ITEM'
        })
    });
    await handleResponse(response);
};

/**
 * Record a standard Warehouse Stock Movement (Inbound, Outbound, or Adjustment)
 * Directly dispatches to API (POST / PUT) without offline fallback.
 */
export const recordStockMovement = async (params: {
    itemId: string | number;
    currentItem?: StorageItem;
    type: 'IN' | 'OUT' | 'ADJUSTMENT';
    quantity: number;
    targetStock?: number;
    date?: string;
    referenceNumber?: string;
    sourceOrDestination?: string;
    reason: string;
    unitPrice?: number;
    operator?: string;
    notes?: string;
}): Promise<{ item: StorageItem; transaction: StockTransaction }> => {
    ensureOnline();

    let item = params.currentItem;
    if (!item) {
        const currentData = await getStorageData();
        item = currentData.items.find(i => String(i.id) === String(params.itemId));
    }

    if (!item) {
        throw new Error('کالای مورد نظر برای ثبت گردش انبار یافت نشد.');
    }

    const prevStock = Number(item.quantity) || 0;
    let newStock = prevStock;
    const qty = Math.abs(Number(params.quantity) || 0);

    if (params.type === 'IN') {
        newStock = prevStock + qty;
    } else if (params.type === 'OUT') {
        if (prevStock < qty) {
            throw new Error(`موجودی فعلی کالا (${prevStock} ${item.unit}) کمتر از مقدار درخواستی برای خروج (${qty} ${item.unit}) است.`);
        }
        newStock = prevStock - qty;
    } else if (params.type === 'ADJUSTMENT') {
        newStock = params.targetStock !== undefined ? Number(params.targetStock) : qty;
    }

    const updatedItem: StorageItem = {
        ...item,
        quantity: Math.max(0, newStock),
        lastRestockDate: params.type === 'IN' ? (params.date?.split(' ')[0] || getTodayGregorianDate()) : item.lastRestockDate,
        updatedAt: getNowGregorianDateTime()
    };

    const movement: StockTransaction = {
        id: `MOV-${Date.now().toString().slice(-6)}`,
        itemId: item.id,
        itemName: item.name || '',
        category: item.category,
        unit: item.unit || 'عدد',
        location: item.location || 'انبار مرکزی',
        type: params.type,
        quantity: qty,
        transactionQuantity: params.type === 'OUT' ? -qty : qty,
        previousStock: prevStock,
        newStock: newStock,
        date: params.date || getNowGregorianDateTime(),
        referenceNumber: params.referenceNumber || '',
        sourceOrDestination: params.sourceOrDestination || '',
        receiverOrSource: params.sourceOrDestination || '',
        reason: params.reason || '',
        unitPrice: params.unitPrice !== undefined ? params.unitPrice : item.unitPrice,
        totalPrice: (params.unitPrice !== undefined ? params.unitPrice : (item.unitPrice || 0)) * qty,
        operator: params.operator || localStorage.getItem('currentUsername') || 'مسئول انبار',
        notes: params.notes || ''
    };

    // 1. Send movement transaction via POST to API endpoints
    await Promise.allSettled([
        fetch(STORAGE_TRANSACTIONS_WEBHOOK_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...getAuthHeaders()
            },
            body: JSON.stringify({
                action: 'STOCK_MOVEMENT',
                transaction: movement,
                item: updatedItem
            })
        }),
        fetch(STORAGE_WEBHOOK_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...getAuthHeaders()
            },
            body: JSON.stringify({
                action: 'STOCK_MOVEMENT',
                transaction: movement,
                item: updatedItem
            })
        })
    ]);

    // 2. Sync updated item stock to API via PUT
    try {
        await updateStorageItem(item.id, {
            quantity: updatedItem.quantity,
            lastRestockDate: updatedItem.lastRestockDate
        });
    } catch (e) {
        console.warn('Item stock PUT notice:', e);
    }

    return { item: updatedItem, transaction: movement };
};

/**
 * Update stock movement record directly via API (PUT)
 */
export const updateStockMovement = async (id: string | number, payload: Partial<StockTransaction>): Promise<StockTransaction> => {
    ensureOnline();
    const updatePayload = {
        id,
        action: 'UPDATE_MOVEMENT',
        ...payload
    };

    const response = await fetch(STORAGE_WEBHOOK_URL, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify(updatePayload)
    });

    const res = await handleResponse(response);
    return (res && typeof res === 'object') ? res : (updatePayload as any);
};

/**
 * Delete stock movement record directly via API (DELETE)
 */
export const deleteStockMovement = async (id: string | number, revertStock: boolean = false, tx?: StockTransaction): Promise<void> => {
    ensureOnline();
    const response = await fetch(STORAGE_WEBHOOK_URL, {
        method: 'DELETE',
        headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders()
        },
        body: JSON.stringify({
            id,
            action: 'DELETE_MOVEMENT',
            revertStock
        })
    });
    await handleResponse(response);

    if (revertStock && tx && tx.itemId) {
        try {
            const data = await getStorageData();
            const currentItem = data.items.find(i => String(i.id) === String(tx.itemId));
            if (currentItem) {
                const qty = Number(tx.quantity) || 0;
                let revertedQty = currentItem.quantity;
                if (tx.type === 'IN') {
                    revertedQty = Math.max(0, currentItem.quantity - qty);
                } else if (tx.type === 'OUT') {
                    revertedQty = currentItem.quantity + qty;
                } else if (tx.type === 'ADJUSTMENT' && tx.previousStock !== undefined) {
                    revertedQty = tx.previousStock;
                }
                await updateStorageItem(currentItem.id, { quantity: revertedQty });
            }
        } catch (e) {
            console.warn('Revert stock notice:', e);
        }
    }
};

// --- Attendance / Timesheet Services ---
export * from './timesheetService';

// --- Operator Call Scores API ---
export const CALL_SCORE_API_URL = `${API_BASE_URL}/call_score`;

export const getCallScores = async (forceRefresh = false): Promise<CallScoreItem[]> => {
    const url = forceRefresh ? `${CALL_SCORE_API_URL}?refresh=1` : CALL_SCORE_API_URL;
    const response = forceRefresh
        ? await fetchWithTimeout(url, { headers: getAuthHeaders() }, 45000)
        : await fetchGetWithOfflineCache(url, { headers: getAuthHeaders() }, 45000);
    const data = await handleResponse(response);
    return Array.isArray(data) ? data : [];
};




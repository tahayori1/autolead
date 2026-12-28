import type { CrmCallLog, StaffUser, TelephonyCallLog, User } from '../types';
import { deleteSingleItemFromMysql, syncSingleItemToMysql } from '../services/mysqlAppStoreClient';

export const RESPONDER_ALIASES_STORAGE_KEY = 'voip_responder_aliases_v1';
export const ANSWERED_CALL_MIN_SECONDS = 5;

export interface ResolvedResponderInfo {
    name: string;
    rawIdentifier: string;
    rawFormatted: string;
    normalizedKey: string;
    isNameResolved: boolean;
}

export interface ResponderCallBreakdown {
    key: string;
    name: string;
    rawIdentifier: string;
    rawFormatted: string;
    isNameResolved: boolean;
    answeredCallsCount: number;
    totalTalkSeconds: number;
    totalTalkFormatted: string;
    callSharePercent: number;
    durationSharePercent: number;
}

export interface LongestCallInfo {
    responderKey: string;
    responderName: string;
    responderRawFormatted: string;
    isNameResolved: boolean;
    durationSeconds: number;
    durationFormatted: string;
    callTime: string;
    direction: 'INBOUND' | 'OUTBOUND' | 'UNKNOWN';
}

export type CrmDatePreset = 'all' | 'today' | 'yesterday' | 'last_7_days' | 'last_30_days' | 'custom';

export interface DateRangeMs {
    startMs: number | null;
    endMs: number | null;
    label?: string;
}

export interface CustomerCallAnalyticsSummary {
    phoneNumber: string;
    normalizedPhone: string;
    formattedPhone: string;
    totalCallAttempts: number;
    answeredCallsCount: number;
    unansweredCallsCount: number;
    totalTalkSeconds: number;
    totalTalkFormatted: string;
    totalQueueWaitSeconds: number;
    totalQueueWaitFormatted: string;
    responders: ResponderCallBreakdown[];
    longestCall: LongestCallInfo | null;
    rawRecordsCount: number;
    totalRecordsBeforeDateFilter?: number;
    activeDateRangeLabel?: string;
}

export interface TelephonyCallGroup {
    cidKey: string;
    primary: TelephonyCallLog;
    logs: TelephonyCallLog[];
    answeredLegs: TelephonyCallLog[];
    isAnswered: boolean;
    waitSeconds: number;
    talkSeconds: number;
}

const KNOWN_USER_DICTIONARY: Record<string, string> = {
    admin: 'مدیر سیستم (سید علی حسینی)',
    administrator: 'مدیر سیستم (سید علی حسینی)',
    hoseini: 'سید علی حسینی',
    hoseinikhodro: 'سید علی حسینی',
    'hoseinikhodro@gmail.com': 'سید علی حسینی',
    tahayori: 'علیرضا طاهری',
    tahayori1: 'علیرضا طاهری',
    'tahayori1@gmail.com': 'علیرضا طاهری',
    taha: 'طاها طاهری',
    system: 'کاربر سیستم',
    'سیستم': 'کاربر سیستم',
    'کاربر سیستم': 'کاربر سیستم',
};

export const toEnglishDigits = (input?: string | number | null): string => {
    if (input === null || input === undefined) return '';
    return String(input)
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
};

export const jalaliToGregorianDate = (jy: number, jm: number, jd: number): [number, number, number] => {
    let jy2 = jy <= 979 ? jy + 621 : jy - 979;
    let days =
        365 * jy2 +
        Math.floor(jy2 / 33) * 8 +
        Math.floor(((jy2 % 33) + 3) / 4) +
        78 +
        jd +
        (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
    let gy = 1600 + 400 * Math.floor(days / 146097);
    days %= 146097;
    if (days >= 36525) {
        days--;
        gy += 100 * Math.floor(days / 36524);
        days %= 36524;
        if (days >= 365) {
            days++;
        }
    }
    gy += 4 * Math.floor(days / 1461);
    days %= 1461;
    if (days >= 366) {
        days--;
        gy += Math.floor(days / 365);
        days %= 365;
    }
    let gd = days + 1;
    const isLeap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
    const salA = [0, 31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let gm = 1;
    for (gm = 1; gm < 13; gm++) {
        const v = salA[gm];
        if (gd <= v) break;
        gd -= v;
    }
    return [gy, gm, gd];
};

export const parseFlexibleDateMs = (input?: string | Date | number | null): number | null => {
    if (input === null || input === undefined || input === '') return null;
    if (input instanceof Date) {
        const t = input.getTime();
        return Number.isFinite(t) ? t : null;
    }
    if (typeof input === 'number') {
        if (!Number.isFinite(input) || input <= 0) return null;
        return input < 1e12 ? input * 1000 : input;
    }

    const raw = toEnglishDigits(String(input)).trim();
    if (!raw) return null;

    // Pure numeric epoch string
    if (/^\d{10,13}$/.test(raw)) {
        const num = Number(raw);
        return raw.length === 10 ? num * 1000 : num;
    }

    // Match YYYY/MM/DD or YYYY-MM-DD with optional HH:mm(:ss)
    const ymdMatch = raw.match(
        /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[\sT]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/
    );
    if (ymdMatch) {
        const year = parseInt(ymdMatch[1], 10);
        const month = parseInt(ymdMatch[2], 10);
        const day = parseInt(ymdMatch[3], 10);
        const hour = ymdMatch[4] ? parseInt(ymdMatch[4], 10) : 0;
        const minute = ymdMatch[5] ? parseInt(ymdMatch[5], 10) : 0;
        const second = ymdMatch[6] ? parseInt(ymdMatch[6], 10) : 0;

        if (month < 1 || month > 12 || day < 1 || day > 31) return null;

        // Jalali range (1300-1599)
        if (year >= 1300 && year <= 1599) {
            const [gy, gm, gd] = jalaliToGregorianDate(year, month, day);
            const dt = new Date(gy, gm - 1, gd, hour, minute, second, 0);
            const t = dt.getTime();
            return Number.isFinite(t) ? t : null;
        }

        // Gregorian local YYYY-MM-DD (no timezone suffix)
        if (year >= 1900 && year <= 2200) {
            const dt = new Date(year, month - 1, day, hour, minute, second, 0);
            const t = dt.getTime();
            return Number.isFinite(t) ? t : null;
        }
    }

    // Fallback to native Date parsing (handles ISO timestamps with Z / timezone offsets)
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;

    const spaceReplaced = Date.parse(raw.replace(' ', 'T'));
    return Number.isFinite(spaceReplaced) ? spaceReplaced : null;
};

const startOfLocalDayMs = (date: Date): number => {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0).getTime();
};

const endOfLocalDayMs = (date: Date): number => {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999).getTime();
};

export const formatDateFaShort = (ms: number): string => {
    try {
        return new Intl.DateTimeFormat('fa-IR', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date(ms));
    } catch {
        return new Date(ms).toISOString().slice(0, 10);
    }
};

export const resolveCrmDateRange = (
    preset: CrmDatePreset = 'all',
    dateFrom?: string,
    dateTo?: string,
    nowInput: Date = new Date()
): DateRangeMs | null => {
    if (!preset || preset === 'all') return null;

    const now = new Date(nowInput.getTime());

    if (preset === 'today') {
        return {
            startMs: startOfLocalDayMs(now),
            endMs: endOfLocalDayMs(now),
            label: 'امروز',
        };
    }

    if (preset === 'yesterday') {
        const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        return {
            startMs: startOfLocalDayMs(y),
            endMs: endOfLocalDayMs(y),
            label: 'دیروز',
        };
    }

    if (preset === 'last_7_days') {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
        return {
            startMs: startOfLocalDayMs(start),
            endMs: endOfLocalDayMs(now),
            label: 'هفته اخیر (۷ روز)',
        };
    }

    if (preset === 'last_30_days') {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
        return {
            startMs: startOfLocalDayMs(start),
            endMs: endOfLocalDayMs(now),
            label: 'ماه اخیر (۳۰ روز)',
        };
    }

    if (preset === 'custom') {
        const fromMsRaw = parseFlexibleDateMs(dateFrom);
        const toMsRaw = parseFlexibleDateMs(dateTo);
        if (fromMsRaw === null && toMsRaw === null) return null;

        let startMs = fromMsRaw !== null ? startOfLocalDayMs(new Date(fromMsRaw)) : null;
        let endMs = toMsRaw !== null ? endOfLocalDayMs(new Date(toMsRaw)) : null;

        if (startMs !== null && endMs !== null && startMs > endMs) {
            const origStart = startMs;
            startMs = startOfLocalDayMs(new Date(endMs));
            endMs = endOfLocalDayMs(new Date(origStart));
        }

        const label =
            startMs !== null && endMs !== null
                ? `از ${formatDateFaShort(startMs)} تا ${formatDateFaShort(endMs)}`
                : startMs !== null
                ? `از ${formatDateFaShort(startMs)}`
                : `تا ${formatDateFaShort(endMs!)}`;

        return { startMs, endMs, label };
    }

    return null;
};

export const isTimestampInDateRange = (
    timestamp?: string | Date | number | null,
    dateRange?: DateRangeMs | null
): boolean => {
    if (!dateRange || (dateRange.startMs === null && dateRange.endMs === null)) {
        return true;
    }
    const ms = parseFlexibleDateMs(timestamp);
    if (ms === null) return false;
    if (dateRange.startMs !== null && ms < dateRange.startMs) return false;
    if (dateRange.endMs !== null && ms > dateRange.endMs) return false;
    return true;
};

export const normalizePhoneDigits = (phone?: string | null): string => {
    return toEnglishDigits(phone).replace(/\D/g, '');
};

export const normalizePhone10 = (phone?: string | null): string => {
    const digits = normalizePhoneDigits(phone);
    if (!digits) return '';
    if (digits.length >= 10) {
        return digits.slice(-10);
    }
    return digits;
};

export const normalizeTo98Phone = (phone?: string | null): string => {
    let clean = normalizePhoneDigits(phone);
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

export const formatPhoneDisplay = (phone?: string | null): string => {
    if (!phone) return 'نامشخص';
    const raw = String(phone).trim();
    const clean = normalizePhoneDigits(raw);
    if (!clean) return raw || 'نامشخص';

    if (clean.startsWith('98') && clean.length === 12) {
        const local = '0' + clean.slice(2);
        return local.replace(/(\d{4})(\d{3})(\d{4})/, '$1 $2 $3');
    }
    if (clean.length === 11 && clean.startsWith('09')) {
        return clean.replace(/(\d{4})(\d{3})(\d{4})/, '$1 $2 $3');
    }
    if (clean.length === 10 && clean.startsWith('9')) {
        const local = '0' + clean;
        return local.replace(/(\d{4})(\d{3})(\d{4})/, '$1 $2 $3');
    }
    return raw;
};

export const formatMinutesSeconds = (totalSeconds: number): string => {
    const safe = Math.max(0, Math.round(Number(totalSeconds) || 0));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${mins.toLocaleString('fa-IR')} دقیقه و ${secs.toLocaleString('fa-IR')} ثانیه`;
};

export const formatWaitDuration = (totalSeconds: number): string => {
    const safe = Math.max(0, Math.round(Number(totalSeconds) || 0));
    if (safe < 60) {
        return `${safe.toLocaleString('fa-IR')} ثانیه`;
    }
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${mins.toLocaleString('fa-IR')} دقیقه و ${secs.toLocaleString('fa-IR')} ثانیه`;
};

export const getResponderAliases = (): Record<string, string> => {
    try {
        if (typeof window === 'undefined' || !window.localStorage) return {};
        const raw = window.localStorage.getItem(RESPONDER_ALIASES_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};

export const normalizeAliasKey = (rawIdentifier: string): string => {
    const trimmed = toEnglishDigits(rawIdentifier).trim();
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length >= 10) return digits.slice(-10);
    if (digits.length > 0 && digits === trimmed) return digits;
    return trimmed.toLowerCase();
};

export const saveResponderAlias = (rawIdentifier: string, displayName: string): Record<string, string> => {
    const key = normalizeAliasKey(rawIdentifier);
    const current = getResponderAliases();
    const cleanName = displayName.trim();
    if (!key) return current;
    if (!cleanName) {
        delete current[key];
        deleteSingleItemFromMysql('crm_responder_aliases', key);
    } else {
        current[key] = cleanName;
        syncSingleItemToMysql('crm_responder_aliases', { alias_key: key, display_name: cleanName });
    }
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(RESPONDER_ALIASES_STORAGE_KEY, JSON.stringify(current));
            window.dispatchEvent(new Event('voip_responder_aliases_updated'));
        }
    } catch {
        // Ignore storage quota errors
    }
    return { ...current };
};

export const removeResponderAlias = (rawIdentifier: string): Record<string, string> => {
    return saveResponderAlias(rawIdentifier, '');
};

export const resolveTelephonyResponderName = (
    rawIdentifier?: string | null,
    staffUsers: StaffUser[] = [],
    customAliases?: Record<string, string>
): ResolvedResponderInfo => {
    const raw = (rawIdentifier || '').toString().trim();
    if (!raw || raw === '-' || raw.toLowerCase() === 'unknown') {
        return {
            name: 'نامشخص',
            rawIdentifier: '',
            rawFormatted: '-',
            normalizedKey: 'unknown',
            isNameResolved: false,
        };
    }

    const aliases = customAliases ?? getResponderAliases();
    const normalizedKey = normalizeAliasKey(raw);
    const rawFormatted = formatPhoneDisplay(raw);

    // 1. Check user-defined alias map first
    if (aliases[normalizedKey]) {
        return {
            name: aliases[normalizedKey],
            rawIdentifier: raw,
            rawFormatted,
            normalizedKey,
            isNameResolved: true,
        };
    }

    const lowerRaw = toEnglishDigits(raw).toLowerCase().trim();
    const digitsRaw = normalizePhoneDigits(raw);
    const last10Raw = digitsRaw.length >= 10 ? digitsRaw.slice(-10) : digitsRaw;

    // 2. Check static known dictionary
    if (KNOWN_USER_DICTIONARY[lowerRaw]) {
        return {
            name: KNOWN_USER_DICTIONARY[lowerRaw],
            rawIdentifier: raw,
            rawFormatted,
            normalizedKey,
            isNameResolved: true,
        };
    }

    // 3. Match against StaffUser list (mobile, username, fullName, email, id)
    if (Array.isArray(staffUsers) && staffUsers.length > 0) {
        const matched = staffUsers.find((s) => {
            const sFull = (s.fullName || s.full_name || '').trim();
            const sUser = (s.username || '').trim();
            const sEmail = (s.email || '').trim();
            const sMobileDigits = normalizePhoneDigits(s.mobile);
            const sMobile10 = sMobileDigits.length >= 10 ? sMobileDigits.slice(-10) : sMobileDigits;
            const sId = String(s.id ?? '');

            const mobileMatch = Boolean(
                sMobile10 &&
                last10Raw &&
                ((sMobile10.length >= 7 && last10Raw.length >= 7 && (sMobile10 === last10Raw || sMobileDigits.endsWith(last10Raw) || digitsRaw.endsWith(sMobile10))) ||
                    sMobileDigits === digitsRaw)
            );

            return (
                mobileMatch ||
                (sUser && sUser.toLowerCase() === lowerRaw) ||
                (sFull && sFull.toLowerCase() === lowerRaw) ||
                (sEmail && sEmail.toLowerCase() === lowerRaw) ||
                (sId && sId === raw)
            );
        });

        if (matched) {
            const resolved = (matched.fullName || matched.full_name || matched.username || '').trim();
            if (resolved) {
                return {
                    name: resolved,
                    rawIdentifier: raw,
                    rawFormatted,
                    normalizedKey,
                    isNameResolved: true,
                };
            }
        }
    }

    // 4. If raw already contains Persian letters (and no '@'), treat it as a Persian name
    const hasPersian = /[\u0600-\u06FF]/.test(raw);
    if (hasPersian && !raw.includes('@')) {
        return {
            name: raw,
            rawIdentifier: raw,
            rawFormatted: raw,
            normalizedKey: raw.toLowerCase(),
            isNameResolved: true,
        };
    }

    // 5. Fallback: unresolved phone/extension
    return {
        name: rawFormatted,
        rawIdentifier: raw,
        rawFormatted,
        normalizedKey,
        isNameResolved: false,
    };
};

export const getTelephonyDurationSeconds = (log: Partial<TelephonyCallLog> | any): number => {
    const raw = log?.callDuration ?? log?.call_duration ?? log?.duration ?? log?.billsec ?? 0;
    const val = Number(raw);
    return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
};

export const getTelephonyWaitingSeconds = (log: Partial<TelephonyCallLog> | any): number => {
    const raw = log?.waitingTime ?? log?.waiting_time ?? log?.waitTime ?? log?.wait_time ?? log?.queueTime ?? log?.queue_time ?? 0;
    const val = Number(raw);
    return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
};

export const getTelephonyDirection = (log: Partial<TelephonyCallLog> | any): 'INBOUND' | 'OUTBOUND' | 'UNKNOWN' => {
    const dir = String(log?.direction || log?.callType || '').toLowerCase();
    if (!dir) return 'UNKNOWN';
    if (dir.includes('out')) return 'OUTBOUND';
    if (dir.includes('in') || dir.includes('did') || dir.includes('enterprise')) return 'INBOUND';
    return 'UNKNOWN';
};

export const extractResponderIdentifier = (log: Partial<TelephonyCallLog> | any, customerPhone?: string): string => {
    const op = String(log?.operator ?? log?.callerNumber ?? '').trim();
    const dest = String(log?.destination ?? log?.calleeNumber ?? '').trim();
    const cust10 = normalizePhone10(customerPhone);

    const op10 = normalizePhone10(op);
    const dest10 = normalizePhone10(dest);

    if (cust10) {
        const opIsCustomer = Boolean(op10 && op10 === cust10);
        const destIsCustomer = Boolean(dest10 && dest10 === cust10);

        if (opIsCustomer && dest && !destIsCustomer) {
            return dest;
        }
        if (destIsCustomer && op && !opIsCustomer) {
            return op;
        }
    }

    const dir = getTelephonyDirection(log);
    if (dir === 'OUTBOUND') {
        if (op && (!cust10 || op10 !== cust10)) return op;
        if (dest && (!cust10 || dest10 !== cust10)) return dest;
    }

    if (dest && (!cust10 || dest10 !== cust10)) return dest;
    if (op && (!cust10 || op10 !== cust10)) return op;
    return dest || op || String(log?.agentName || '').trim();
};

export const groupTelephonyCallsByCid = (logs: TelephonyCallLog[]): TelephonyCallGroup[] => {
    if (!Array.isArray(logs) || logs.length === 0) return [];

    // Deduplicate exact identical rows by id if present
    const seenIds = new Set<string>();
    const uniqueLogs: TelephonyCallLog[] = [];
    logs.forEach((log) => {
        if (!log || typeof log !== 'object') return;
        const idStr = log.id !== undefined && log.id !== null ? String(log.id).trim() : '';
        if (idStr) {
            if (seenIds.has(idStr)) return;
            seenIds.add(idStr);
        }
        uniqueLogs.push(log);
    });

    const cidMap = new Map<string, TelephonyCallLog[]>();
    uniqueLogs.forEach((log, idx) => {
        const cid = log.cid ? String(log.cid).trim() : '';
        const key = cid ? `cid:${cid}` : `row:${log.id || idx}`;
        const existing = cidMap.get(key);
        if (existing) {
            existing.push(log);
        } else {
            cidMap.set(key, [log]);
        }
    });

    const groups: TelephonyCallGroup[] = [];
    cidMap.forEach((groupLogs, cidKey) => {
        const answeredLegs = groupLogs.filter((l) => getTelephonyDurationSeconds(l) > ANSWERED_CALL_MIN_SECONDS);
        const isAnswered = answeredLegs.length > 0;
        const primary = isAnswered ? answeredLegs[0] : groupLogs[0];
        const waitSeconds = groupLogs.reduce((maxWait, l) => Math.max(maxWait, getTelephonyWaitingSeconds(l)), 0);
        const talkSeconds = answeredLegs.reduce((sum, l) => sum + getTelephonyDurationSeconds(l), 0);

        groups.push({
            cidKey,
            primary,
            logs: groupLogs,
            answeredLegs,
            isAnswered,
            waitSeconds,
            talkSeconds,
        });
    });

    return groups;
};

const roundPercent = (value: number): number => {
    return Math.round(value * 10) / 10;
};

const getResponderMergeKey = (resolved: ResolvedResponderInfo): string => {
    if (resolved.isNameResolved && resolved.name && resolved.name !== 'نامشخص') {
        return `person:${resolved.name.trim().toLowerCase()}`;
    }
    return resolved.normalizedKey;
};

export const analyzeCustomerCalls = (
    phoneNumber: string,
    telephonyLogs: TelephonyCallLog[] = [],
    staffUsers: StaffUser[] = [],
    customAliases?: Record<string, string>,
    crmCallLogs: CrmCallLog[] = [],
    dateRange?: DateRangeMs | null
): CustomerCallAnalyticsSummary => {
    const normalizedPhone = normalizeTo98Phone(phoneNumber);
    const formattedPhone = formatPhoneDisplay(phoneNumber || normalizedPhone);
    const cust10 = normalizePhone10(phoneNumber);
    const aliases = customAliases ?? getResponderAliases();
    const hasActiveDateRange = Boolean(dateRange && (dateRange.startMs !== null || dateRange.endMs !== null));

    // Filter telephony logs to ones relevant to this phone number when mixed lists are passed
    const phoneMatchedTelephonyLogs = (telephonyLogs || []).filter((log) => {
        if (!cust10) return true;
        const op10 = normalizePhone10(log.operator);
        const dest10 = normalizePhone10(log.destination);
        const caller10 = normalizePhone10((log as any).callerNumber);
        const callee10 = normalizePhone10((log as any).calleeNumber);
        const custField10 = normalizePhone10((log as any).customerNumber);
        // If the log has none of those populated, keep it; otherwise require match with cust10
        const hasAnyNumber = Boolean(op10 || dest10 || caller10 || callee10 || custField10);
        if (!hasAnyNumber) return true;
        return op10 === cust10 || dest10 === cust10 || caller10 === cust10 || callee10 === cust10 || custField10 === cust10;
    });

    const relevantTelephonyLogs = hasActiveDateRange
        ? phoneMatchedTelephonyLogs.filter((log) =>
              isTimestampInDateRange(log.callTime || log.created_at, dateRange)
          )
        : phoneMatchedTelephonyLogs;

    const groups = groupTelephonyCallsByCid(relevantTelephonyLogs);

    let answeredCallsCount = 0;
    let unansweredCallsCount = 0;
    let totalTalkSeconds = 0;
    let totalQueueWaitSeconds = 0;
    let longestCall: LongestCallInfo | null = null;

    const responderMap = new Map<
        string,
        {
            key: string;
            name: string;
            rawIdentifier: string;
            rawFormatted: string;
            isNameResolved: boolean;
            answeredCallsCount: number;
            totalTalkSeconds: number;
        }
    >();

    const seenAnsweredLegSignatures = new Set<string>();

    groups.forEach((group) => {
        totalQueueWaitSeconds += group.waitSeconds;
        if (group.isAnswered) {
            answeredCallsCount += 1;
        } else {
            unansweredCallsCount += 1;
        }

        group.answeredLegs.forEach((leg) => {
            const dur = getTelephonyDurationSeconds(leg);
            const rawResponder = extractResponderIdentifier(leg, phoneNumber);
            const resolved = resolveTelephonyResponderName(rawResponder, staffUsers, aliases);
            const mergeKey = getResponderMergeKey(resolved);
            const callTime = leg.callTime || leg.created_at || '';

            // Deduplicate identical duplicate leg echoes inside same cid
            const sig = `${group.cidKey}|${mergeKey}|${dur}|${callTime}`;
            if (seenAnsweredLegSignatures.has(sig)) return;
            seenAnsweredLegSignatures.add(sig);

            totalTalkSeconds += dur;

            const existing = responderMap.get(mergeKey);
            if (existing) {
                existing.answeredCallsCount += 1;
                existing.totalTalkSeconds += dur;
            } else {
                responderMap.set(mergeKey, {
                    key: resolved.normalizedKey,
                    name: resolved.name,
                    rawIdentifier: resolved.rawIdentifier,
                    rawFormatted: resolved.rawFormatted,
                    isNameResolved: resolved.isNameResolved,
                    answeredCallsCount: 1,
                    totalTalkSeconds: dur,
                });
            }

            if (!longestCall || dur > longestCall.durationSeconds) {
                longestCall = {
                    responderKey: resolved.normalizedKey,
                    responderName: resolved.name,
                    responderRawFormatted: resolved.rawFormatted,
                    isNameResolved: resolved.isNameResolved,
                    durationSeconds: dur,
                    durationFormatted: formatMinutesSeconds(dur),
                    callTime,
                    direction: getTelephonyDirection(leg),
                };
            }
        });
    });

    // Optional fallback / supplement from real CrmCallLogs (only real calls with duration > ANSWERED_CALL_MIN_SECONDS)
    if (Array.isArray(crmCallLogs) && crmCallLogs.length > 0 && groups.length === 0) {
        const matchingCrmCalls = crmCallLogs.filter((c) => {
            if (!c) return false;
            const c10 = normalizePhone10(c.customerNumber || (c as any).callerNumber || (c as any).calleeNumber);
            if (cust10 && c10 && c10 !== cust10) return false;
            if (hasActiveDateRange && !isTimestampInDateRange(c.timestamp, dateRange)) return false;
            const dur = Number(c.duration ?? (c as any).callDuration) || 0;
            const notes = String(c.notes || '');
            // Exclude CRM audit entries (lead creation / edits)
            if (dur <= 0 && (notes.includes('تغییر اطلاعات') || notes.includes('به‌روزرسانی مشخصات') || notes.includes('ایجاد سرنخ'))) {
                return false;
            }
            return true;
        });

        matchingCrmCalls.forEach((c) => {
            const dur = Number(c.duration ?? (c as any).callDuration) || 0;
            const wait = getTelephonyWaitingSeconds(c);
            totalQueueWaitSeconds += wait;
            const isAns = dur > ANSWERED_CALL_MIN_SECONDS || (c.callStatus === 'SUCCESSFUL' && dur > 0);
            if (isAns) {
                answeredCallsCount += 1;
                totalTalkSeconds += dur;
                const rawAgent = c.agentName || (c as any).destination || c.followUpPhone || 'نامشخص';
                const resolved = resolveTelephonyResponderName(rawAgent, staffUsers, aliases);
                const mergeKey = getResponderMergeKey(resolved);
                const existing = responderMap.get(mergeKey);
                if (existing) {
                    existing.answeredCallsCount += 1;
                    existing.totalTalkSeconds += dur;
                } else {
                    responderMap.set(mergeKey, {
                        key: resolved.normalizedKey,
                        name: resolved.name,
                        rawIdentifier: resolved.rawIdentifier,
                        rawFormatted: resolved.rawFormatted,
                        isNameResolved: resolved.isNameResolved,
                        answeredCallsCount: 1,
                        totalTalkSeconds: dur,
                    });
                }

                if (!longestCall || dur > longestCall.durationSeconds) {
                    longestCall = {
                        responderKey: resolved.normalizedKey,
                        responderName: resolved.name,
                        responderRawFormatted: resolved.rawFormatted,
                        isNameResolved: resolved.isNameResolved,
                        durationSeconds: dur,
                        durationFormatted: formatMinutesSeconds(dur),
                        callTime: c.timestamp || '',
                        direction: c.callType === 'OUTBOUND' ? 'OUTBOUND' : 'INBOUND',
                    };
                }
            } else {
                unansweredCallsCount += 1;
            }
        });
    }

    const totalResponderInteractions = Array.from(responderMap.values()).reduce(
        (sum, r) => sum + r.answeredCallsCount,
        0
    );

    const responders: ResponderCallBreakdown[] = Array.from(responderMap.values())
        .sort((a, b) => {
            if (b.answeredCallsCount !== a.answeredCallsCount) {
                return b.answeredCallsCount - a.answeredCallsCount;
            }
            return b.totalTalkSeconds - a.totalTalkSeconds;
        })
        .map((r) => ({
            ...r,
            totalTalkFormatted: formatMinutesSeconds(r.totalTalkSeconds),
            callSharePercent:
                totalResponderInteractions > 0
                    ? roundPercent((r.answeredCallsCount / totalResponderInteractions) * 100)
                    : 0,
            durationSharePercent:
                totalTalkSeconds > 0 ? roundPercent((r.totalTalkSeconds / totalTalkSeconds) * 100) : 0,
        }));

    return {
        phoneNumber: phoneNumber || formattedPhone,
        normalizedPhone,
        formattedPhone,
        totalCallAttempts: answeredCallsCount + unansweredCallsCount,
        answeredCallsCount,
        unansweredCallsCount,
        totalTalkSeconds,
        totalTalkFormatted: formatMinutesSeconds(totalTalkSeconds),
        totalQueueWaitSeconds,
        totalQueueWaitFormatted: formatWaitDuration(totalQueueWaitSeconds),
        responders,
        longestCall,
        rawRecordsCount: relevantTelephonyLogs.length,
        totalRecordsBeforeDateFilter: phoneMatchedTelephonyLogs.length,
        activeDateRangeLabel: hasActiveDateRange ? dateRange?.label : undefined,
    };
};

export const formatPercentFa = (pct: number): string => {
    const rounded = Math.round((Number(pct) || 0) * 10) / 10;
    return `${rounded.toLocaleString('fa-IR')}٪`;
};

export interface PeriodResponderLongestCall {
    durationSeconds: number;
    durationFormatted: string;
    customerName: string;
    customerPhone: string;
    callTime: string;
}

export interface PeriodResponderRankingItem {
    key: string;
    name: string;
    rawIdentifier: string;
    rawFormatted: string;
    isNameResolved: boolean;
    answeredCallsCount: number;
    callSharePercent: number;
    totalTalkSeconds: number;
    totalTalkFormatted: string;
    talkSharePercent: number;
    uniqueCustomersCount: number;
    avgTalkSeconds: number;
    avgTalkFormatted: string;
    longestCall: PeriodResponderLongestCall | null;
    championScore: number;
}

export interface PeriodRespondersAnalyticsSummary {
    championTitle: string;
    periodLabel: string;
    totalDistinctPhonesInScope: number;
    loadedDistinctPhonesCount: number;
    phonesWithCallsCount: number;
    totalCallAttempts: number;
    totalAnsweredCalls: number;
    totalUnansweredCalls: number;
    totalTalkSeconds: number;
    totalTalkFormatted: string;
    totalQueueWaitSeconds: number;
    totalQueueWaitFormatted: string;
    responders: PeriodResponderRankingItem[];
    overallChampion: PeriodResponderRankingItem | null;
    topTalkResponder: PeriodResponderRankingItem | null;
    topCallsResponder: PeriodResponderRankingItem | null;
}

export const getPeriodChampionTitle = (
    datePreset: CrmDatePreset = 'all',
    activeDateRangeLabel?: string
): string => {
    switch (datePreset) {
        case 'today':
            return 'قهرمان امروز';
        case 'yesterday':
            return 'قهرمان دیروز';
        case 'last_7_days':
            return 'قهرمان هفته اخیر';
        case 'last_30_days':
            return 'قهرمان ماه اخیر';
        case 'custom':
            return activeDateRangeLabel ? `قهرمان بازه (${activeDateRangeLabel})` : 'قهرمان بازه انتخابی';
        case 'all':
        default:
            return 'قهرمان کل دوره';
    }
};

export const analyzePeriodResponders = (
    users: Array<Pick<User, 'id' | 'FullName' | 'Number'>>,
    telephonyLogsByPhone10: Record<string, TelephonyCallLog[]>,
    staffUsers: StaffUser[] = [],
    customAliases?: Record<string, string>,
    crmCallLogs: CrmCallLog[] = [],
    dateRange?: DateRangeMs | null,
    datePreset: CrmDatePreset = 'all'
): PeriodRespondersAnalyticsSummary => {
    const aliases = customAliases ?? getResponderAliases();
    const hasActiveDateRange = Boolean(dateRange && (dateRange.startMs !== null || dateRange.endMs !== null));
    const periodLabel = (hasActiveDateRange && dateRange?.label) || 'همه زمان‌ها';
    const championTitle = getPeriodChampionTitle(datePreset, dateRange?.label);

    // Deduplicate customers by 10-digit normalized phone number
    const distinctPhonesMap = new Map<string, { name: string; rawPhone: string }>();
    users.forEach((u) => {
        const p10 = normalizePhone10(u.Number);
        if (!p10) return;
        const existing = distinctPhonesMap.get(p10);
        if (!existing) {
            distinctPhonesMap.set(p10, {
                name: (u.FullName || '').trim() || formatPhoneDisplay(u.Number),
                rawPhone: u.Number,
            });
        } else if (
            (!existing.name || existing.name.startsWith('0')) &&
            u.FullName &&
            u.FullName.trim()
        ) {
            existing.name = u.FullName.trim();
        }
    });

    // If users list is empty or callers passed preloaded telephony map directly, include loaded keys
    const targetPhones: Array<[string, { name: string; rawPhone: string }]> = Array.from(distinctPhonesMap.entries());

    let loadedDistinctPhonesCount = 0;
    let phonesWithCallsCount = 0;
    let totalAnsweredCalls = 0;
    let totalUnansweredCalls = 0;
    let totalTalkSeconds = 0;
    let totalQueueWaitSeconds = 0;

    const responderMap = new Map<
        string,
        {
            key: string;
            name: string;
            rawIdentifier: string;
            rawFormatted: string;
            isNameResolved: boolean;
            answeredCallsCount: number;
            totalTalkSeconds: number;
            uniquePhones: Set<string>;
            longestCall: PeriodResponderLongestCall | null;
        }
    >();

    const seenLegSignatures = new Set<string>();

    // Index CRM fallback logs by phone10 once for fast lookup
    const crmCallsByPhone10 = new Map<string, CrmCallLog[]>();
    if (Array.isArray(crmCallLogs) && crmCallLogs.length > 0) {
        crmCallLogs.forEach((c) => {
            if (!c) return;
            const c10 = normalizePhone10(
                c.customerNumber || (c as any).callerNumber || (c as any).calleeNumber
            );
            if (!c10) return;
            if (hasActiveDateRange && !isTimestampInDateRange(c.timestamp, dateRange)) return;
            const dur = Number(c.duration ?? (c as any).callDuration) || 0;
            const notes = String(c.notes || '');
            if (
                dur <= 0 &&
                (notes.includes('تغییر اطلاعات') ||
                    notes.includes('به‌روزرسانی مشخصات') ||
                    notes.includes('ایجاد سرنخ'))
            ) {
                return;
            }
            const arr = crmCallsByPhone10.get(c10);
            if (arr) arr.push(c);
            else crmCallsByPhone10.set(c10, [c]);
        });
    }

    targetPhones.forEach(([phone10, customerInfo]) => {
        const rawLogs = telephonyLogsByPhone10[phone10];
        const isLoaded = Array.isArray(rawLogs);
        if (isLoaded) {
            loadedDistinctPhonesCount += 1;
        }

        const phoneMatchedVoip = isLoaded
            ? rawLogs.filter((log) => {
                  const op10 = normalizePhone10(log.operator);
                  const dest10 = normalizePhone10(log.destination);
                  const caller10 = normalizePhone10((log as any).callerNumber);
                  const callee10 = normalizePhone10((log as any).calleeNumber);
                  const custField10 = normalizePhone10((log as any).customerNumber);
                  const hasAny = Boolean(op10 || dest10 || caller10 || callee10 || custField10);
                  if (!hasAny) return true;
                  return (
                      op10 === phone10 ||
                      dest10 === phone10 ||
                      caller10 === phone10 ||
                      callee10 === phone10 ||
                      custField10 === phone10
                  );
              })
            : [];

        const filteredVoip = hasActiveDateRange
            ? phoneMatchedVoip.filter((log) =>
                  isTimestampInDateRange(log.callTime || log.created_at, dateRange)
              )
            : phoneMatchedVoip;

        const groups = groupTelephonyCallsByCid(filteredVoip);
        let customerHasCallsInRange = false;

        if (groups.length > 0) {
            customerHasCallsInRange = true;
            groups.forEach((group) => {
                totalQueueWaitSeconds += group.waitSeconds;
                if (group.isAnswered) {
                    totalAnsweredCalls += 1;
                } else {
                    totalUnansweredCalls += 1;
                }

                group.answeredLegs.forEach((leg) => {
                    const dur = getTelephonyDurationSeconds(leg);
                    const rawResponder = extractResponderIdentifier(leg, customerInfo.rawPhone);
                    const resolved = resolveTelephonyResponderName(rawResponder, staffUsers, aliases);
                    const mergeKey = getResponderMergeKey(resolved);
                    const callTime = leg.callTime || leg.created_at || '';

                    const sig = `${phone10}|${group.cidKey}|${mergeKey}|${dur}|${callTime}`;
                    if (seenLegSignatures.has(sig)) return;
                    seenLegSignatures.add(sig);

                    totalTalkSeconds += dur;

                    let entry = responderMap.get(mergeKey);
                    if (!entry) {
                        entry = {
                            key: resolved.normalizedKey,
                            name: resolved.name,
                            rawIdentifier: resolved.rawIdentifier,
                            rawFormatted: resolved.rawFormatted,
                            isNameResolved: resolved.isNameResolved,
                            answeredCallsCount: 0,
                            totalTalkSeconds: 0,
                            uniquePhones: new Set<string>(),
                            longestCall: null,
                        };
                        responderMap.set(mergeKey, entry);
                    }

                    entry.answeredCallsCount += 1;
                    entry.totalTalkSeconds += dur;
                    entry.uniquePhones.add(phone10);

                    if (!entry.longestCall || dur > entry.longestCall.durationSeconds) {
                        entry.longestCall = {
                            durationSeconds: dur,
                            durationFormatted: formatMinutesSeconds(dur),
                            customerName: customerInfo.name,
                            customerPhone: formatPhoneDisplay(customerInfo.rawPhone),
                            callTime,
                        };
                    }
                });
            });
        } else if (isLoaded) {
            // Fallback to real CRM call logs only when VoIP logs for this loaded customer are empty
            const matchingCrm = crmCallsByPhone10.get(phone10) || [];
            if (matchingCrm.length > 0) {
                customerHasCallsInRange = true;
                matchingCrm.forEach((c) => {
                    const dur = Number(c.duration ?? (c as any).callDuration) || 0;
                    const wait = getTelephonyWaitingSeconds(c);
                    totalQueueWaitSeconds += wait;
                    const isAns =
                        dur > ANSWERED_CALL_MIN_SECONDS || (c.callStatus === 'SUCCESSFUL' && dur > 0);
                    if (isAns) {
                        totalAnsweredCalls += 1;
                        totalTalkSeconds += dur;
                        const rawAgent =
                            c.agentName || (c as any).destination || c.followUpPhone || 'نامشخص';
                        const resolved = resolveTelephonyResponderName(rawAgent, staffUsers, aliases);
                        const mergeKey = getResponderMergeKey(resolved);
                        let entry = responderMap.get(mergeKey);
                        if (!entry) {
                            entry = {
                                key: resolved.normalizedKey,
                                name: resolved.name,
                                rawIdentifier: resolved.rawIdentifier,
                                rawFormatted: resolved.rawFormatted,
                                isNameResolved: resolved.isNameResolved,
                                answeredCallsCount: 0,
                                totalTalkSeconds: 0,
                                uniquePhones: new Set<string>(),
                                longestCall: null,
                            };
                            responderMap.set(mergeKey, entry);
                        }
                        entry.answeredCallsCount += 1;
                        entry.totalTalkSeconds += dur;
                        entry.uniquePhones.add(phone10);

                        if (!entry.longestCall || dur > entry.longestCall.durationSeconds) {
                            entry.longestCall = {
                                durationSeconds: dur,
                                durationFormatted: formatMinutesSeconds(dur),
                                customerName: customerInfo.name,
                                customerPhone: formatPhoneDisplay(customerInfo.rawPhone),
                                callTime: c.timestamp || '',
                            };
                        }
                    } else {
                        totalUnansweredCalls += 1;
                    }
                });
            }
        }

        if (customerHasCallsInRange) {
            phonesWithCallsCount += 1;
        }
    });

    const totalResponderCalls = Array.from(responderMap.values()).reduce(
        (sum, r) => sum + r.answeredCallsCount,
        0
    );

    const responders: PeriodResponderRankingItem[] = Array.from(responderMap.values()).map((r) => {
        const callSharePercent =
            totalResponderCalls > 0
                ? roundPercent((r.answeredCallsCount / totalResponderCalls) * 100)
                : 0;
        const talkSharePercent =
            totalTalkSeconds > 0
                ? roundPercent((r.totalTalkSeconds / totalTalkSeconds) * 100)
                : 0;
        const championScore = roundPercent((callSharePercent + talkSharePercent) / 2);
        const avgTalkSeconds =
            r.answeredCallsCount > 0 ? Math.round(r.totalTalkSeconds / r.answeredCallsCount) : 0;

        return {
            key: r.key,
            name: r.name,
            rawIdentifier: r.rawIdentifier,
            rawFormatted: r.rawFormatted,
            isNameResolved: r.isNameResolved,
            answeredCallsCount: r.answeredCallsCount,
            callSharePercent,
            totalTalkSeconds: r.totalTalkSeconds,
            totalTalkFormatted: formatMinutesSeconds(r.totalTalkSeconds),
            talkSharePercent,
            uniqueCustomersCount: r.uniquePhones.size,
            avgTalkSeconds,
            avgTalkFormatted: formatMinutesSeconds(avgTalkSeconds),
            longestCall: r.longestCall,
            championScore,
        };
    });

    const byChampion = [...responders].sort((a, b) => {
        if (b.championScore !== a.championScore) return b.championScore - a.championScore;
        if (b.totalTalkSeconds !== a.totalTalkSeconds) return b.totalTalkSeconds - a.totalTalkSeconds;
        return b.answeredCallsCount - a.answeredCallsCount;
    });

    const byTalk = [...responders].sort((a, b) => {
        if (b.totalTalkSeconds !== a.totalTalkSeconds) return b.totalTalkSeconds - a.totalTalkSeconds;
        if (b.answeredCallsCount !== a.answeredCallsCount) return b.answeredCallsCount - a.answeredCallsCount;
        return b.uniqueCustomersCount - a.uniqueCustomersCount;
    });

    const byCalls = [...responders].sort((a, b) => {
        if (b.answeredCallsCount !== a.answeredCallsCount) return b.answeredCallsCount - a.answeredCallsCount;
        if (b.totalTalkSeconds !== a.totalTalkSeconds) return b.totalTalkSeconds - a.totalTalkSeconds;
        return b.uniqueCustomersCount - a.uniqueCustomersCount;
    });

    return {
        championTitle,
        periodLabel,
        totalDistinctPhonesInScope: targetPhones.length,
        loadedDistinctPhonesCount,
        phonesWithCallsCount,
        totalCallAttempts: totalAnsweredCalls + totalUnansweredCalls,
        totalAnsweredCalls,
        totalUnansweredCalls,
        totalTalkSeconds,
        totalTalkFormatted: formatMinutesSeconds(totalTalkSeconds),
        totalQueueWaitSeconds,
        totalQueueWaitFormatted: formatWaitDuration(totalQueueWaitSeconds),
        responders: byChampion,
        overallChampion: byChampion[0] || null,
        topTalkResponder: byTalk[0] || null,
        topCallsResponder: byCalls[0] || null,
    };
};

export type HotNumberLevel = 'blazing' | 'hot' | 'warm';

export interface HotCustomerNumberItem {
    rank: number;
    user: User;
    phone10: string;
    formattedPhone: string;
    summary: CustomerCallAnalyticsSummary;
    hotScore: number;
    hotLevel: HotNumberLevel;
    hotBadges: string[];
    isHotNumber: boolean;
}

export interface HotNumbersAnalyticsSummary {
    periodLabel: string;
    totalDistinctPhonesInScope: number;
    loadedDistinctPhonesCount: number;
    hotNumbers: HotCustomerNumberItem[];
    hotNumbersByPhone10: Record<string, HotCustomerNumberItem>;
    hottestCustomer: HotCustomerNumberItem | null;
    topTalkCustomer: HotCustomerNumberItem | null;
    topCallsCustomer: HotCustomerNumberItem | null;
}

export const analyzeHotCustomerNumbers = (
    users: User[],
    analyticsByPhone10: Record<string, CustomerCallAnalyticsSummary>,
    dateRange?: DateRangeMs | null
): HotNumbersAnalyticsSummary => {
    const hasActiveDateRange = Boolean(dateRange && (dateRange.startMs !== null || dateRange.endMs !== null));
    const periodLabel = (hasActiveDateRange && dateRange?.label) || 'همه زمان‌ها';

    // Deduplicate customers by phone10 (keep the richest/primary user record)
    const userByPhone10 = new Map<string, User>();
    users.forEach((u) => {
        const p10 = normalizePhone10(u.Number);
        if (!p10) return;
        const existing = userByPhone10.get(p10);
        if (!existing) {
            userByPhone10.set(p10, u);
        } else if ((!existing.FullName || !existing.FullName.trim()) && u.FullName && u.FullName.trim()) {
            userByPhone10.set(p10, u);
        }
    });

    const totalDistinctPhonesInScope = userByPhone10.size;
    let loadedDistinctPhonesCount = 0;

    const candidates: Array<{
        user: User;
        phone10: string;
        summary: CustomerCallAnalyticsSummary;
        effectiveCalls: number;
    }> = [];

    userByPhone10.forEach((user, phone10) => {
        const summary = analyticsByPhone10[phone10];
        if (!summary) return;
        loadedDistinctPhonesCount += 1;
        if (summary.totalCallAttempts <= 0 && summary.totalTalkSeconds <= 0) return;
        const effectiveCalls = summary.answeredCallsCount > 0 ? summary.answeredCallsCount : summary.totalCallAttempts;
        candidates.push({ user, phone10, summary, effectiveCalls });
    });

    if (candidates.length === 0) {
        return {
            periodLabel,
            totalDistinctPhonesInScope,
            loadedDistinctPhonesCount,
            hotNumbers: [],
            hotNumbersByPhone10: {},
            hottestCustomer: null,
            topTalkCustomer: null,
            topCallsCustomer: null,
        };
    }

    const maxTalk = Math.max(1, ...candidates.map((c) => c.summary.totalTalkSeconds));
    const maxCalls = Math.max(1, ...candidates.map((c) => c.effectiveCalls));
    const topTalkSeconds = Math.max(...candidates.map((c) => c.summary.totalTalkSeconds));
    const topCallsCount = Math.max(...candidates.map((c) => c.effectiveCalls));

    const scored = candidates.map((c) => {
        const talkRatio = c.summary.totalTalkSeconds / maxTalk;
        const callsRatio = c.effectiveCalls / maxCalls;
        // Weighted blend: talk duration 55% + call frequency 45%
        const hotScore = roundPercent((talkRatio * 0.55 + callsRatio * 0.45) * 100);

        const hotBadges: string[] = [];
        if (topTalkSeconds > 0 && c.summary.totalTalkSeconds === topTalkSeconds) {
            hotBadges.push('بیشترین زمان مکالمه');
        } else if (talkRatio >= 0.65 && c.summary.totalTalkSeconds > 0) {
            hotBadges.push('مکالمه طولانی');
        }
        if (topCallsCount > 0 && c.effectiveCalls === topCallsCount) {
            hotBadges.push('بیشترین تعداد تماس');
        } else if (callsRatio >= 0.65 && c.effectiveCalls >= 2) {
            hotBadges.push('تماس‌های پرتکرار');
        }
        if (c.summary.responders.length >= 2) {
            hotBadges.push(`${c.summary.responders.length.toLocaleString('fa-IR')} پاسخ‌دهنده`);
        }

        return {
            ...c,
            hotScore,
            hotBadges,
        };
    });

    scored.sort((a, b) => {
        if (b.hotScore !== a.hotScore) return b.hotScore - a.hotScore;
        if (b.summary.totalTalkSeconds !== a.summary.totalTalkSeconds) {
            return b.summary.totalTalkSeconds - a.summary.totalTalkSeconds;
        }
        return b.effectiveCalls - a.effectiveCalls;
    });

    // Mark top customers as hot numbers (top 20% or score >= 40 or at least top 5 with >= 2 calls or >= 60s talk)
    const hotCutoffRank = Math.max(3, Math.ceil(scored.length * 0.25));

    const hotNumbers: HotCustomerNumberItem[] = scored.map((c, idx) => {
        const rank = idx + 1;
        const hasSubstantialActivity = c.summary.totalTalkSeconds >= 30 || c.effectiveCalls >= 2;
        const isHotNumber =
            (rank === 1 && (c.summary.totalTalkSeconds > 0 || c.effectiveCalls > 0)) ||
            (hasSubstantialActivity && (rank <= hotCutoffRank || c.hotScore >= 40));

        let hotLevel: HotNumberLevel = 'warm';
        if (c.hotScore >= 75 || rank <= 2) {
            hotLevel = 'blazing';
        } else if (isHotNumber) {
            hotLevel = 'hot';
        }

        return {
            rank,
            user: c.user,
            phone10: c.phone10,
            formattedPhone: c.summary.formattedPhone,
            summary: c.summary,
            hotScore: c.hotScore,
            hotLevel,
            hotBadges: c.hotBadges,
            isHotNumber,
        };
    });

    const hotNumbersByPhone10: Record<string, HotCustomerNumberItem> = {};
    hotNumbers.forEach((item) => {
        hotNumbersByPhone10[item.phone10] = item;
    });

    const byTalk = [...hotNumbers].sort((a, b) =>
        b.summary.totalTalkSeconds !== a.summary.totalTalkSeconds
            ? b.summary.totalTalkSeconds - a.summary.totalTalkSeconds
            : b.summary.answeredCallsCount - a.summary.answeredCallsCount
    );

    const byCalls = [...hotNumbers].sort((a, b) => {
        const callsA = a.summary.answeredCallsCount || a.summary.totalCallAttempts;
        const callsB = b.summary.answeredCallsCount || b.summary.totalCallAttempts;
        return callsB !== callsA
            ? callsB - callsA
            : b.summary.totalTalkSeconds - a.summary.totalTalkSeconds;
    });

    return {
        periodLabel,
        totalDistinctPhonesInScope,
        loadedDistinctPhonesCount,
        hotNumbers,
        hotNumbersByPhone10,
        hottestCustomer: hotNumbers[0] || null,
        topTalkCustomer: byTalk[0] || null,
        topCallsCustomer: byCalls[0] || null,
    };
};

export type ResponderTrendDirection = 'up' | 'down' | 'stable';

export interface ResponderDailyMetric {
    calls: number;
    talkSeconds: number;
    talkMinutes: number;
    uniqueCustomersCount: number;
}

export interface ResponderTrendDayPoint {
    dateKey: string;
    timestampMs: number;
    dateLabel: string;
    fullDateLabel: string;
    weekdayLabel: string;
    totalCalls: number;
    totalTalkSeconds: number;
    totalTalkMinutes: number;
    byResponder: Record<string, ResponderDailyMetric>;
}

export interface ResponderTrendSeriesItem {
    key: string;
    mergeKey: string;
    seriesId: string;
    name: string;
    rawIdentifier: string;
    rawFormatted: string;
    isNameResolved: boolean;
    color: string;
    totalCalls: number;
    totalTalkSeconds: number;
    totalTalkMinutes: number;
    totalTalkFormatted: string;
    uniqueCustomersCount: number;
    activeDaysCount: number;
    firstHalfAvgTalkMinutes: number;
    secondHalfAvgTalkMinutes: number;
    talkChangePercent: number;
    firstHalfAvgCalls: number;
    secondHalfAvgCalls: number;
    callsChangePercent: number;
    trendDirection: ResponderTrendDirection;
    callsTrendDirection: ResponderTrendDirection;
    peakDay: {
        dateKey: string;
        fullDateLabel: string;
        calls: number;
        talkSeconds: number;
        talkFormatted: string;
    } | null;
}

export interface PeriodRespondersTrendSummary {
    isMultiDayRange: boolean;
    isSingleCalendarDaySelection: boolean;
    dayCount: number;
    periodLabel: string;
    days: ResponderTrendDayPoint[];
    responders: ResponderTrendSeriesItem[];
    topGrowthResponder: ResponderTrendSeriesItem | null;
    topDeclineResponder: ResponderTrendSeriesItem | null;
    chartData: Array<Record<string, string | number>>;
}

const TREND_SERIES_COLORS = [
    '#0ea5e9', // sky
    '#10b981', // emerald
    '#f59e0b', // amber
    '#8b5cf6', // violet
    '#f43f5e', // rose
    '#06b6d4', // cyan
    '#ec4899', // pink
    '#6366f1', // indigo
    '#84cc16', // lime
    '#ea580c', // orange
];

const toLocalDayKey = (ms: number): string => {
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};

const formatJalaliMonthDay = (ms: number): string => {
    try {
        return new Intl.DateTimeFormat('fa-IR', {
            month: '2-digit',
            day: '2-digit',
        }).format(new Date(ms));
    } catch {
        return toLocalDayKey(ms).slice(5);
    }
};

const formatWeekdayFaShort = (ms: number): string => {
    try {
        return new Intl.DateTimeFormat('fa-IR', {
            weekday: 'short',
        }).format(new Date(ms));
    } catch {
        return '';
    }
};

const calcTrendChangePercent = (firstHalfAvg: number, secondHalfAvg: number): number => {
    if (firstHalfAvg <= 0 && secondHalfAvg <= 0) return 0;
    if (firstHalfAvg <= 0 && secondHalfAvg > 0) return 100;
    return roundPercent(((secondHalfAvg - firstHalfAvg) / firstHalfAvg) * 100);
};

const resolveTrendDirection = (changePct: number): ResponderTrendDirection => {
    if (changePct >= 5) return 'up';
    if (changePct <= -5) return 'down';
    return 'stable';
};

export const analyzePeriodRespondersTrend = (
    users: Array<Pick<User, 'id' | 'FullName' | 'Number'>>,
    telephonyLogsByPhone10: Record<string, TelephonyCallLog[]>,
    staffUsers: StaffUser[] = [],
    customAliases?: Record<string, string>,
    crmCallLogs: CrmCallLog[] = [],
    dateRange?: DateRangeMs | null,
    datePreset: CrmDatePreset = 'all'
): PeriodRespondersTrendSummary => {
    const aliases = customAliases ?? getResponderAliases();
    const hasActiveDateRange = Boolean(dateRange && (dateRange.startMs !== null || dateRange.endMs !== null));
    const periodLabel = (hasActiveDateRange && dateRange?.label) || 'همه زمان‌ها';

    const isSingleCalendarDaySelection =
        datePreset === 'today' ||
        datePreset === 'yesterday' ||
        Boolean(
            datePreset === 'custom' &&
                dateRange &&
                typeof dateRange.startMs === 'number' &&
                typeof dateRange.endMs === 'number' &&
                toLocalDayKey(dateRange.startMs) === toLocalDayKey(dateRange.endMs)
        );

    // Deduplicate customers by 10-digit normalized phone number
    const distinctPhonesMap = new Map<string, { name: string; rawPhone: string }>();
    users.forEach((u) => {
        const p10 = normalizePhone10(u.Number);
        if (!p10) return;
        if (!distinctPhonesMap.has(p10)) {
            distinctPhonesMap.set(p10, {
                name: (u.FullName || '').trim() || formatPhoneDisplay(u.Number),
                rawPhone: u.Number,
            });
        }
    });

    // Index CRM fallback logs by phone10 once
    const crmCallsByPhone10 = new Map<string, CrmCallLog[]>();
    if (Array.isArray(crmCallLogs) && crmCallLogs.length > 0) {
        crmCallLogs.forEach((c) => {
            if (!c) return;
            const c10 = normalizePhone10(
                c.customerNumber || (c as any).callerNumber || (c as any).calleeNumber
            );
            if (!c10) return;
            if (hasActiveDateRange && !isTimestampInDateRange(c.timestamp, dateRange)) return;
            const dur = Number(c.duration ?? (c as any).callDuration) || 0;
            const notes = String(c.notes || '');
            if (
                dur <= 0 &&
                (notes.includes('تغییر اطلاعات') ||
                    notes.includes('به‌روزرسانی مشخصات') ||
                    notes.includes('ایجاد سرنخ'))
            ) {
                return;
            }
            const arr = crmCallsByPhone10.get(c10);
            if (arr) arr.push(c);
            else crmCallsByPhone10.set(c10, [c]);
        });
    }

    const responderMetaMap = new Map<
        string,
        {
            key: string;
            mergeKey: string;
            name: string;
            rawIdentifier: string;
            rawFormatted: string;
            isNameResolved: boolean;
            totalCalls: number;
            totalTalkSeconds: number;
            uniquePhones: Set<string>;
        }
    >();

    // dayKey -> mergeKey -> { calls, talkSeconds, uniquePhones }
    const dayResponderMap = new Map<
        string,
        Map<string, { calls: number; talkSeconds: number; uniquePhones: Set<string> }>
    >();
    const dayTimestampMap = new Map<string, number>();
    const seenLegSignatures = new Set<string>();

    const recordDailyEvent = (
        callTimestampMs: number,
        phone10: string,
        dur: number,
        resolved: ResolvedResponderInfo
    ) => {
        const mergeKey = getResponderMergeKey(resolved);
        const dayStartMs = startOfLocalDayMs(new Date(callTimestampMs));
        const dayKey = toLocalDayKey(dayStartMs);
        if (!dayTimestampMap.has(dayKey)) {
            dayTimestampMap.set(dayKey, dayStartMs);
        }

        let meta = responderMetaMap.get(mergeKey);
        if (!meta) {
            meta = {
                key: resolved.normalizedKey,
                mergeKey,
                name: resolved.name,
                rawIdentifier: resolved.rawIdentifier,
                rawFormatted: resolved.rawFormatted,
                isNameResolved: resolved.isNameResolved,
                totalCalls: 0,
                totalTalkSeconds: 0,
                uniquePhones: new Set<string>(),
            };
            responderMetaMap.set(mergeKey, meta);
        }
        meta.totalCalls += 1;
        meta.totalTalkSeconds += dur;
        meta.uniquePhones.add(phone10);

        let perDay = dayResponderMap.get(dayKey);
        if (!perDay) {
            perDay = new Map();
            dayResponderMap.set(dayKey, perDay);
        }
        let cell = perDay.get(mergeKey);
        if (!cell) {
            cell = { calls: 0, talkSeconds: 0, uniquePhones: new Set<string>() };
            perDay.set(mergeKey, cell);
        }
        cell.calls += 1;
        cell.talkSeconds += dur;
        cell.uniquePhones.add(phone10);
    };

    distinctPhonesMap.forEach((customerInfo, phone10) => {
        const rawLogs = telephonyLogsByPhone10[phone10];
        const isLoaded = Array.isArray(rawLogs);

        const phoneMatchedVoip = isLoaded
            ? rawLogs.filter((log) => {
                  const op10 = normalizePhone10(log.operator);
                  const dest10 = normalizePhone10(log.destination);
                  const caller10 = normalizePhone10((log as any).callerNumber);
                  const callee10 = normalizePhone10((log as any).calleeNumber);
                  const custField10 = normalizePhone10((log as any).customerNumber);
                  const hasAny = Boolean(op10 || dest10 || caller10 || callee10 || custField10);
                  if (!hasAny) return true;
                  return (
                      op10 === phone10 ||
                      dest10 === phone10 ||
                      caller10 === phone10 ||
                      callee10 === phone10 ||
                      custField10 === phone10
                  );
              })
            : [];

        const filteredVoip = hasActiveDateRange
            ? phoneMatchedVoip.filter((log) =>
                  isTimestampInDateRange(log.callTime || log.created_at, dateRange)
              )
            : phoneMatchedVoip;

        const groups = groupTelephonyCallsByCid(filteredVoip);

        if (groups.length > 0) {
            groups.forEach((group) => {
                group.answeredLegs.forEach((leg) => {
                    const dur = getTelephonyDurationSeconds(leg);
                    const callTime = leg.callTime || leg.created_at || '';
                    const tsMs = parseFlexibleDateMs(callTime);
                    if (tsMs === null) return;

                    const rawResponder = extractResponderIdentifier(leg, customerInfo.rawPhone);
                    const resolved = resolveTelephonyResponderName(rawResponder, staffUsers, aliases);
                    const mergeKey = getResponderMergeKey(resolved);
                    const sig = `${phone10}|${group.cidKey}|${mergeKey}|${dur}|${callTime}`;
                    if (seenLegSignatures.has(sig)) return;
                    seenLegSignatures.add(sig);

                    recordDailyEvent(tsMs, phone10, dur, resolved);
                });
            });
        } else if (isLoaded) {
            const matchingCrm = crmCallsByPhone10.get(phone10) || [];
            matchingCrm.forEach((c) => {
                const dur = Number(c.duration ?? (c as any).callDuration) || 0;
                const isAns =
                    dur > ANSWERED_CALL_MIN_SECONDS || (c.callStatus === 'SUCCESSFUL' && dur > 0);
                if (!isAns) return;
                const tsMs = parseFlexibleDateMs(c.timestamp);
                if (tsMs === null) return;
                const rawAgent = c.agentName || (c as any).destination || c.followUpPhone || 'نامشخص';
                const resolved = resolveTelephonyResponderName(rawAgent, staffUsers, aliases);
                recordDailyEvent(tsMs, phone10, dur, resolved);
            });
        }
    });

    // Build chronological calendar days axis
    const orderedDayKeys: Array<{ dayKey: string; timestampMs: number }> = [];
    const fillContinuousDays = (startMs: number, endMs: number, maxDays: number): boolean => {
        const s = startOfLocalDayMs(new Date(startMs));
        const e = startOfLocalDayMs(new Date(endMs));
        if (e < s) return false;
        const approxDays = Math.round((e - s) / 86400000) + 1;
        if (approxDays > maxDays) return false;
        const cursor = new Date(s);
        while (startOfLocalDayMs(cursor) <= e) {
            const ms = startOfLocalDayMs(cursor);
            orderedDayKeys.push({ dayKey: toLocalDayKey(ms), timestampMs: ms });
            cursor.setDate(cursor.getDate() + 1);
        }
        return true;
    };

    let usedContinuousBounds = false;
    if (
        !isSingleCalendarDaySelection &&
        hasActiveDateRange &&
        dateRange &&
        typeof dateRange.startMs === 'number' &&
        typeof dateRange.endMs === 'number'
    ) {
        usedContinuousBounds = fillContinuousDays(dateRange.startMs, dateRange.endMs, 92);
    }

    if (!usedContinuousBounds) {
        const observedKeys = Array.from(dayTimestampMap.entries()).sort((a, b) => a[1] - b[1]);
        if (observedKeys.length >= 2) {
            const minMs = observedKeys[0][1];
            const maxMs = observedKeys[observedKeys.length - 1][1];
            const filled = fillContinuousDays(minMs, maxMs, 62);
            if (!filled) {
                observedKeys.forEach(([dayKey, timestampMs]) => {
                    orderedDayKeys.push({ dayKey, timestampMs });
                });
            }
        } else {
            observedKeys.forEach(([dayKey, timestampMs]) => {
                orderedDayKeys.push({ dayKey, timestampMs });
            });
        }
    }

    // Sort responders by total talk seconds descending, assign safe Recharts seriesId + color
    const sortedMeta = Array.from(responderMetaMap.values()).sort((a, b) => {
        if (b.totalTalkSeconds !== a.totalTalkSeconds) return b.totalTalkSeconds - a.totalTalkSeconds;
        return b.totalCalls - a.totalCalls;
    });

    const seriesIdByMergeKey = new Map<string, string>();
    sortedMeta.forEach((m, idx) => {
        seriesIdByMergeKey.set(m.mergeKey, `r_${idx}`);
    });

    // Build day points
    const days: ResponderTrendDayPoint[] = orderedDayKeys.map(({ dayKey, timestampMs }) => {
        const perDay = dayResponderMap.get(dayKey);
        const byResponder: Record<string, ResponderDailyMetric> = {};
        let totalCalls = 0;
        let totalTalkSeconds = 0;

        if (perDay) {
            perDay.forEach((val, mergeKey) => {
                totalCalls += val.calls;
                totalTalkSeconds += val.talkSeconds;
                byResponder[mergeKey] = {
                    calls: val.calls,
                    talkSeconds: val.talkSeconds,
                    talkMinutes: Math.round((val.talkSeconds / 60) * 10) / 10,
                    uniqueCustomersCount: val.uniquePhones.size,
                };
            });
        }

        return {
            dateKey: dayKey,
            timestampMs,
            dateLabel: formatJalaliMonthDay(timestampMs),
            fullDateLabel: formatDateFaShort(timestampMs),
            weekdayLabel: formatWeekdayFaShort(timestampMs),
            totalCalls,
            totalTalkSeconds,
            totalTalkMinutes: Math.round((totalTalkSeconds / 60) * 10) / 10,
            byResponder,
        };
    });

    // Build flat chartData rows with safe keys (`talk_r_0`, `calls_r_0`, `cust_r_0`)
    const chartData: Array<Record<string, string | number>> = days.map((day) => {
        const row: Record<string, string | number> = {
            dateKey: day.dateKey,
            dateLabel: day.dateLabel,
            fullDateLabel: day.fullDateLabel,
            weekdayLabel: day.weekdayLabel,
            totalCalls: day.totalCalls,
            totalTalkMinutes: day.totalTalkMinutes,
        };
        sortedMeta.forEach((m) => {
            const sid = seriesIdByMergeKey.get(m.mergeKey)!;
            const metric = day.byResponder[m.mergeKey];
            row[`talk_${sid}`] = metric ? metric.talkMinutes : 0;
            row[`calls_${sid}`] = metric ? metric.calls : 0;
            row[`cust_${sid}`] = metric ? metric.uniqueCustomersCount : 0;
        });
        return row;
    });

    // Compute per-responder growth/decline (second half daily avg vs first half daily avg)
    const nDays = days.length;
    const mid = Math.floor(nDays / 2);
    const firstHalfDays = nDays >= 2 ? days.slice(0, mid) : days;
    const secondHalfDays = nDays >= 2 ? days.slice(mid) : [];

    const responders: ResponderTrendSeriesItem[] = sortedMeta.map((m, idx) => {
        const sid = seriesIdByMergeKey.get(m.mergeKey)!;
        const color = TREND_SERIES_COLORS[idx % TREND_SERIES_COLORS.length];

        let activeDaysCount = 0;
        let peakDay: ResponderTrendSeriesItem['peakDay'] = null;

        days.forEach((d) => {
            const metric = d.byResponder[m.mergeKey];
            if (metric && (metric.calls > 0 || metric.talkSeconds > 0)) {
                activeDaysCount += 1;
                if (
                    !peakDay ||
                    metric.talkSeconds > peakDay.talkSeconds ||
                    (metric.talkSeconds === peakDay.talkSeconds && metric.calls > peakDay.calls)
                ) {
                    peakDay = {
                        dateKey: d.dateKey,
                        fullDateLabel: d.fullDateLabel,
                        calls: metric.calls,
                        talkSeconds: metric.talkSeconds,
                        talkFormatted: formatMinutesSeconds(metric.talkSeconds),
                    };
                }
            }
        });

        let firstHalfTalkSec = 0;
        let firstHalfCalls = 0;
        firstHalfDays.forEach((d) => {
            const metric = d.byResponder[m.mergeKey];
            if (metric) {
                firstHalfTalkSec += metric.talkSeconds;
                firstHalfCalls += metric.calls;
            }
        });

        let secondHalfTalkSec = 0;
        let secondHalfCalls = 0;
        secondHalfDays.forEach((d) => {
            const metric = d.byResponder[m.mergeKey];
            if (metric) {
                secondHalfTalkSec += metric.talkSeconds;
                secondHalfCalls += metric.calls;
            }
        });

        const fCount = Math.max(1, firstHalfDays.length);
        const sCount = Math.max(1, secondHalfDays.length);

        const firstHalfAvgTalkMinutes =
            nDays >= 2 ? Math.round(((firstHalfTalkSec / 60) / fCount) * 10) / 10 : 0;
        const secondHalfAvgTalkMinutes =
            nDays >= 2 ? Math.round(((secondHalfTalkSec / 60) / sCount) * 10) / 10 : 0;
        const talkChangePercent =
            nDays >= 2
                ? calcTrendChangePercent(firstHalfAvgTalkMinutes, secondHalfAvgTalkMinutes)
                : 0;

        const firstHalfAvgCalls = nDays >= 2 ? Math.round((firstHalfCalls / fCount) * 10) / 10 : 0;
        const secondHalfAvgCalls = nDays >= 2 ? Math.round((secondHalfCalls / sCount) * 10) / 10 : 0;
        const callsChangePercent =
            nDays >= 2 ? calcTrendChangePercent(firstHalfAvgCalls, secondHalfAvgCalls) : 0;

        return {
            key: m.key,
            mergeKey: m.mergeKey,
            seriesId: sid,
            name: m.name,
            rawIdentifier: m.rawIdentifier,
            rawFormatted: m.rawFormatted,
            isNameResolved: m.isNameResolved,
            color,
            totalCalls: m.totalCalls,
            totalTalkSeconds: m.totalTalkSeconds,
            totalTalkMinutes: Math.round((m.totalTalkSeconds / 60) * 10) / 10,
            totalTalkFormatted: formatMinutesSeconds(m.totalTalkSeconds),
            uniqueCustomersCount: m.uniquePhones.size,
            activeDaysCount,
            firstHalfAvgTalkMinutes,
            secondHalfAvgTalkMinutes,
            talkChangePercent,
            firstHalfAvgCalls,
            secondHalfAvgCalls,
            callsChangePercent,
            trendDirection: resolveTrendDirection(talkChangePercent),
            callsTrendDirection: resolveTrendDirection(callsChangePercent),
            peakDay,
        };
    });

    // Identify highest growth & steepest decline responders
    const growthCandidates = responders
        .filter((r) => r.talkChangePercent >= 5)
        .sort((a, b) => {
            // Prioritize responders who had baseline in first half over pure 0->100% newcomers when comparing big jumps,
            // unless all are newcomers
            const aHasBase = a.firstHalfAvgTalkMinutes > 0 ? 1 : 0;
            const bHasBase = b.firstHalfAvgTalkMinutes > 0 ? 1 : 0;
            if (aHasBase !== bHasBase) return bHasBase - aHasBase;
            if (b.talkChangePercent !== a.talkChangePercent) return b.talkChangePercent - a.talkChangePercent;
            return b.totalTalkSeconds - a.totalTalkSeconds;
        });

    const declineCandidates = responders
        .filter((r) => r.talkChangePercent <= -5)
        .sort((a, b) => {
            if (a.talkChangePercent !== b.talkChangePercent) return a.talkChangePercent - b.talkChangePercent;
            return b.totalTalkSeconds - a.totalTalkSeconds;
        });

    const isMultiDayRange =
        !isSingleCalendarDaySelection &&
        (datePreset === 'last_7_days' ||
            datePreset === 'last_30_days' ||
            days.length > 1 ||
            Boolean(
                datePreset === 'custom' &&
                    dateRange &&
                    (typeof dateRange.startMs !== 'number' ||
                        typeof dateRange.endMs !== 'number' ||
                        toLocalDayKey(dateRange.startMs) !== toLocalDayKey(dateRange.endMs))
            ));

    return {
        isMultiDayRange,
        isSingleCalendarDaySelection,
        dayCount: days.length,
        periodLabel,
        days,
        responders,
        topGrowthResponder: growthCandidates[0] || null,
        topDeclineResponder: declineCandidates[0] || null,
        chartData,
    };
};

export interface HourlyBucketStat {
    hour: number;
    hourLabel: string;
    rangeLabel: string;
    answeredCalls: number;
    totalTalkSeconds: number;
    totalTalkMinutes: number;
    totalTalkFormatted: string;
    uniqueCustomersCount: number;
    isOffHoursBucket: boolean;
    offHoursCalls: number;
    offHoursTalkSeconds: number;
    isEveningShiftBucket: boolean;
    eveningShiftCalls: number;
    eveningShiftTalkSeconds: number;
    isFinalHourBucket: boolean;
    finalHourCalls: number;
    finalHourTalkSeconds: number;
}

export interface DailyPeakHourItem {
    dateKey: string;
    timestampMs: number;
    fullDateLabel: string;
    weekdayLabel: string;
    totalAnsweredCalls: number;
    totalTalkSeconds: number;
    totalTalkFormatted: string;
    peakHour: number | null;
    peakHourRangeLabel: string;
    peakHourCalls: number;
    peakHourTalkSeconds: number;
    peakHourTalkFormatted: string;
    offHoursCalls: number;
    offHoursTalkSeconds: number;
    offHoursTalkFormatted: string;
    eveningShiftCalls: number;
    eveningShiftTalkSeconds: number;
    eveningShiftTalkFormatted: string;
    finalHourCalls: number;
    finalHourTalkSeconds: number;
    finalHourTalkFormatted: string;
    topResponderAtPeak: string | null;
}

export interface ResponderHourlyProfile {
    key: string;
    mergeKey: string;
    seriesId: string;
    name: string;
    rawIdentifier: string;
    rawFormatted: string;
    isNameResolved: boolean;
    color: string;
    totalAnsweredCalls: number;
    totalTalkSeconds: number;
    totalTalkFormatted: string;
    peakHourByCalls: number | null;
    peakHourByCallsLabel: string;
    peakHourByCallsCount: number;
    peakHourByTalk: number | null;
    peakHourByTalkLabel: string;
    peakHourByTalkFormatted: string;
    topHours: Array<{
        hour: number;
        rangeLabel: string;
        calls: number;
        talkSeconds: number;
        talkFormatted: string;
        sharePercent: number;
    }>;
    hourly: HourlyBucketStat[];
    offHoursCallsCount: number;
    offHoursTalkSeconds: number;
    offHoursTalkFormatted: string;
    offHoursCallsShareOfOwnPercent: number;
    offHoursShareOfTeamCallsPercent: number;
    offHoursShareOfTeamTalkPercent: number;
    beforeWorkCallsCount: number;
    beforeWorkTalkSeconds: number;
    beforeWorkTalkFormatted: string;
    afterWorkCallsCount: number;
    afterWorkTalkSeconds: number;
    afterWorkTalkFormatted: string;
    latestOffHoursCallTime: string | null;
    // Evening shift: 17:30 - 20:00
    eveningShiftCallsCount: number;
    eveningShiftTalkSeconds: number;
    eveningShiftTalkFormatted: string;
    eveningShiftCallsShareOfOwnPercent: number;
    eveningShiftShareOfTeamCallsPercent: number;
    eveningShiftShareOfTeamTalkPercent: number;
    earlyEveningCallsCount: number; // 17:30 - 19:00
    earlyEveningTalkSeconds: number;
    earlyEveningTalkFormatted: string;
    // Final working hour: 19:00 - 20:00
    finalHourCallsCount: number;
    finalHourTalkSeconds: number;
    finalHourTalkFormatted: string;
    finalHourCallsShareOfOwnPercent: number;
    finalHourShareOfTeamCallsPercent: number;
    finalHourShareOfTeamTalkPercent: number;
}

export interface OffHoursCallEvent {
    id: string;
    timestampMs: number;
    responderKey: string;
    responderName: string;
    customerName: string;
    customerPhone: string;
    callTime: string;
    fullDateLabel: string;
    timeLabel: string;
    durationSeconds: number;
    durationFormatted: string;
    periodType: 'before_work' | 'after_work';
}

export interface EveningShiftCallEvent {
    id: string;
    timestampMs: number;
    responderKey: string;
    responderName: string;
    customerName: string;
    customerPhone: string;
    callTime: string;
    fullDateLabel: string;
    timeLabel: string;
    durationSeconds: number;
    durationFormatted: string;
    isFinalHour: boolean; // true if 19:00 - 19:59, false if 17:30 - 18:59
}

export interface PeriodHourlyAndOffHoursSummary {
    periodLabel: string;
    totalAnsweredCallsWithTime: number;
    totalTalkSecondsWithTime: number;
    totalTalkFormatted: string;
    periodPeakHourByCalls: HourlyBucketStat | null;
    periodPeakHourByTalk: HourlyBucketStat | null;
    topPeriodHours: HourlyBucketStat[];
    hourlyDistribution: HourlyBucketStat[];
    dailyPeakHours: DailyPeakHourItem[];
    responders: ResponderHourlyProfile[];
    offHoursTotalCalls: number;
    offHoursTotalTalkSeconds: number;
    offHoursTotalTalkFormatted: string;
    offHoursCallsPercent: number;
    offHoursBeforeWorkCalls: number;
    offHoursBeforeWorkTalkSeconds: number;
    offHoursBeforeWorkTalkFormatted: string;
    offHoursAfterWorkCalls: number;
    offHoursAfterWorkTalkSeconds: number;
    offHoursAfterWorkTalkFormatted: string;
    topOffHoursCallsResponder: ResponderHourlyProfile | null;
    topOffHoursTalkResponder: ResponderHourlyProfile | null;
    offHoursRespondersRanking: ResponderHourlyProfile[];
    recentOffHoursCalls: OffHoursCallEvent[];
    // Evening shift: 17:30 - 20:00
    eveningShiftTotalCalls: number;
    eveningShiftTotalTalkSeconds: number;
    eveningShiftTotalTalkFormatted: string;
    eveningShiftCallsPercent: number;
    topEveningShiftCallsResponder: ResponderHourlyProfile | null;
    topEveningShiftTalkResponder: ResponderHourlyProfile | null;
    eveningShiftRespondersRanking: ResponderHourlyProfile[];
    recentEveningShiftCalls: EveningShiftCallEvent[];
    // Final hour: 19:00 - 20:00
    finalHourTotalCalls: number;
    finalHourTotalTalkSeconds: number;
    finalHourTotalTalkFormatted: string;
    finalHourCallsPercent: number;
    topFinalHourCallsResponder: ResponderHourlyProfile | null;
    topFinalHourTalkResponder: ResponderHourlyProfile | null;
    finalHourRespondersRanking: ResponderHourlyProfile[];
}

const toFaTwoDigits = (n: number): string => {
    const padded = String(Math.max(0, Math.floor(n))).padStart(2, '0');
    return padded.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
};

export const formatHourShortFa = (hour: number): string => `${toFaTwoDigits(hour)}:۰۰`;

export const formatHourRangeFa = (hour: number): string => {
    const nextHour = (hour + 1) % 24;
    return `${toFaTwoDigits(hour)}:۰۰ تا ${toFaTwoDigits(nextHour)}:۰۰`;
};

const hasExplicitTimeComponent = (input?: string | Date | number | null): boolean => {
    if (input === null || input === undefined || input === '') return false;
    if (input instanceof Date || typeof input === 'number') return true;
    const raw = toEnglishDigits(String(input)).trim();
    return /\d{1,2}:\d{2}/.test(raw);
};

export const classifyOffHoursLocalTime = (
    hour: number,
    minute: number
): 'before_work' | 'after_work' | null => {
    const totalMinutes = hour * 60 + minute;
    // Before 08:30 (510 min) or at/after 20:00 (1200 min)
    if (totalMinutes < 8 * 60 + 30) return 'before_work';
    if (totalMinutes >= 20 * 60) return 'after_work';
    return null;
};

export const classifyEveningShiftLocalTime = (
    hour: number,
    minute: number
): { isEveningShift: boolean; isFinalHour: boolean } => {
    const totalMinutes = hour * 60 + minute;
    // Evening shift: 17:30 (1050 min) to 19:59 (< 1200 min)
    const isEveningShift = totalMinutes >= 17 * 60 + 30 && totalMinutes < 20 * 60;
    // Final working hour: 19:00 (1140 min) to 19:59 (< 1200 min)
    const isFinalHour = totalMinutes >= 19 * 60 && totalMinutes < 20 * 60;
    return { isEveningShift, isFinalHour };
};

export const analyzeHourlyAndOffHoursCalls = (
    users: Array<Pick<User, 'id' | 'FullName' | 'Number'>>,
    telephonyLogsByPhone10: Record<string, TelephonyCallLog[]>,
    staffUsers: StaffUser[] = [],
    customAliases?: Record<string, string>,
    crmCallLogs: CrmCallLog[] = [],
    dateRange?: DateRangeMs | null
): PeriodHourlyAndOffHoursSummary => {
    const aliases = customAliases ?? getResponderAliases();
    const hasActiveDateRange = Boolean(dateRange && (dateRange.startMs !== null || dateRange.endMs !== null));
    const periodLabel = (hasActiveDateRange && dateRange?.label) || 'همه زمان‌ها';

    // Deduplicate customers by 10-digit normalized phone number
    const distinctPhonesMap = new Map<string, { name: string; rawPhone: string }>();
    users.forEach((u) => {
        const p10 = normalizePhone10(u.Number);
        if (!p10) return;
        const existing = distinctPhonesMap.get(p10);
        if (!existing) {
            distinctPhonesMap.set(p10, {
                name: (u.FullName || '').trim() || formatPhoneDisplay(u.Number),
                rawPhone: u.Number,
            });
        } else if ((!existing.name || existing.name.startsWith('0')) && u.FullName && u.FullName.trim()) {
            existing.name = u.FullName.trim();
        }
    });

    // Index CRM fallback logs by phone10 once
    const crmCallsByPhone10 = new Map<string, CrmCallLog[]>();
    if (Array.isArray(crmCallLogs) && crmCallLogs.length > 0) {
        crmCallLogs.forEach((c) => {
            if (!c) return;
            const c10 = normalizePhone10(
                c.customerNumber || (c as any).callerNumber || (c as any).calleeNumber
            );
            if (!c10) return;
            if (hasActiveDateRange && !isTimestampInDateRange(c.timestamp, dateRange)) return;
            const dur = Number(c.duration ?? (c as any).callDuration) || 0;
            const notes = String(c.notes || '');
            if (
                dur <= 0 &&
                (notes.includes('تغییر اطلاعات') ||
                    notes.includes('به‌روزرسانی مشخصات') ||
                    notes.includes('ایجاد سرنخ'))
            ) {
                return;
            }
            const arr = crmCallsByPhone10.get(c10);
            if (arr) arr.push(c);
            else crmCallsByPhone10.set(c10, [c]);
        });
    }

    type InternalHourAcc = {
        calls: number;
        talkSeconds: number;
        uniquePhones: Set<string>;
        offHoursCalls: number;
        offHoursTalkSeconds: number;
        eveningShiftCalls: number;
        eveningShiftTalkSeconds: number;
        finalHourCalls: number;
        finalHourTalkSeconds: number;
    };

    const create24HourArray = (): InternalHourAcc[] =>
        Array.from({ length: 24 }, () => ({
            calls: 0,
            talkSeconds: 0,
            uniquePhones: new Set<string>(),
            offHoursCalls: 0,
            offHoursTalkSeconds: 0,
            eveningShiftCalls: 0,
            eveningShiftTalkSeconds: 0,
            finalHourCalls: 0,
            finalHourTalkSeconds: 0,
        }));

    const globalHours = create24HourArray();

    // Daily accumulator: dayKey -> { timestampMs, totalCalls, totalTalkSeconds, offHoursCalls, offHoursTalkSeconds, eveningShift..., finalHour..., hours: [24] }
    const dayAccMap = new Map<
        string,
        {
            timestampMs: number;
            totalCalls: number;
            totalTalkSeconds: number;
            offHoursCalls: number;
            offHoursTalkSeconds: number;
            eveningShiftCalls: number;
            eveningShiftTalkSeconds: number;
            finalHourCalls: number;
            finalHourTalkSeconds: number;
            hours: Array<{
                calls: number;
                talkSeconds: number;
                responderCounts: Map<string, { name: string; calls: number; talkSeconds: number }>;
            }>;
        }
    >();

    // Responder accumulator
    const responderAccMap = new Map<
        string,
        {
            key: string;
            mergeKey: string;
            name: string;
            rawIdentifier: string;
            rawFormatted: string;
            isNameResolved: boolean;
            totalCalls: number;
            totalTalkSeconds: number;
            hours: InternalHourAcc[];
            offHoursCallsCount: number;
            offHoursTalkSeconds: number;
            beforeWorkCallsCount: number;
            beforeWorkTalkSeconds: number;
            afterWorkCallsCount: number;
            afterWorkTalkSeconds: number;
            latestOffHoursMs: number;
            latestOffHoursCallTime: string | null;
            eveningShiftCallsCount: number;
            eveningShiftTalkSeconds: number;
            earlyEveningCallsCount: number;
            earlyEveningTalkSeconds: number;
            finalHourCallsCount: number;
            finalHourTalkSeconds: number;
        }
    >();

    let totalAnsweredCallsWithTime = 0;
    let totalTalkSecondsWithTime = 0;
    let offHoursTotalCalls = 0;
    let offHoursTotalTalkSeconds = 0;
    let offHoursBeforeWorkCalls = 0;
    let offHoursBeforeWorkTalkSeconds = 0;
    let offHoursAfterWorkCalls = 0;
    let offHoursAfterWorkTalkSeconds = 0;
    let eveningShiftTotalCalls = 0;
    let eveningShiftTotalTalkSeconds = 0;
    let finalHourTotalCalls = 0;
    let finalHourTotalTalkSeconds = 0;
    const recentOffHoursCalls: OffHoursCallEvent[] = [];
    const recentEveningShiftCalls: EveningShiftCallEvent[] = [];
    const seenLegSignatures = new Set<string>();

    const recordEvent = (
        eventId: string,
        rawCallTime: string,
        phone10: string,
        customerInfo: { name: string; rawPhone: string },
        dur: number,
        resolved: ResolvedResponderInfo
    ) => {
        if (!hasExplicitTimeComponent(rawCallTime)) return;
        const tsMs = parseFlexibleDateMs(rawCallTime);
        if (tsMs === null) return;

        const dt = new Date(tsMs);
        const hour = dt.getHours();
        const minute = dt.getMinutes();
        const offType = classifyOffHoursLocalTime(hour, minute);
        const { isEveningShift, isFinalHour } = classifyEveningShiftLocalTime(hour, minute);
        const mergeKey = getResponderMergeKey(resolved);

        totalAnsweredCallsWithTime += 1;
        totalTalkSecondsWithTime += dur;

        // Global hourly bucket
        const gBucket = globalHours[hour];
        gBucket.calls += 1;
        gBucket.talkSeconds += dur;
        gBucket.uniquePhones.add(phone10);
        if (offType) {
            gBucket.offHoursCalls += 1;
            gBucket.offHoursTalkSeconds += dur;
        }
        if (isEveningShift) {
            gBucket.eveningShiftCalls += 1;
            gBucket.eveningShiftTalkSeconds += dur;
        }
        if (isFinalHour) {
            gBucket.finalHourCalls += 1;
            gBucket.finalHourTalkSeconds += dur;
        }

        // Daily peak accumulator
        const dayStartMs = startOfLocalDayMs(dt);
        const dayKey = toLocalDayKey(dayStartMs);
        let dayAcc = dayAccMap.get(dayKey);
        if (!dayAcc) {
            dayAcc = {
                timestampMs: dayStartMs,
                totalCalls: 0,
                totalTalkSeconds: 0,
                offHoursCalls: 0,
                offHoursTalkSeconds: 0,
                eveningShiftCalls: 0,
                eveningShiftTalkSeconds: 0,
                finalHourCalls: 0,
                finalHourTalkSeconds: 0,
                hours: Array.from({ length: 24 }, () => ({
                    calls: 0,
                    talkSeconds: 0,
                    responderCounts: new Map(),
                })),
            };
            dayAccMap.set(dayKey, dayAcc);
        }
        dayAcc.totalCalls += 1;
        dayAcc.totalTalkSeconds += dur;
        if (offType) {
            dayAcc.offHoursCalls += 1;
            dayAcc.offHoursTalkSeconds += dur;
        }
        if (isEveningShift) {
            dayAcc.eveningShiftCalls += 1;
            dayAcc.eveningShiftTalkSeconds += dur;
        }
        if (isFinalHour) {
            dayAcc.finalHourCalls += 1;
            dayAcc.finalHourTalkSeconds += dur;
        }
        const dayHourAcc = dayAcc.hours[hour];
        dayHourAcc.calls += 1;
        dayHourAcc.talkSeconds += dur;
        const existingDayResp = dayHourAcc.responderCounts.get(mergeKey);
        if (existingDayResp) {
            existingDayResp.calls += 1;
            existingDayResp.talkSeconds += dur;
        } else {
            dayHourAcc.responderCounts.set(mergeKey, {
                name: resolved.name,
                calls: 1,
                talkSeconds: dur,
            });
        }

        // Responder hourly accumulator
        let rAcc = responderAccMap.get(mergeKey);
        if (!rAcc) {
            rAcc = {
                key: resolved.normalizedKey,
                mergeKey,
                name: resolved.name,
                rawIdentifier: resolved.rawIdentifier,
                rawFormatted: resolved.rawFormatted,
                isNameResolved: resolved.isNameResolved,
                totalCalls: 0,
                totalTalkSeconds: 0,
                hours: create24HourArray(),
                offHoursCallsCount: 0,
                offHoursTalkSeconds: 0,
                beforeWorkCallsCount: 0,
                beforeWorkTalkSeconds: 0,
                afterWorkCallsCount: 0,
                afterWorkTalkSeconds: 0,
                latestOffHoursMs: 0,
                latestOffHoursCallTime: null,
                eveningShiftCallsCount: 0,
                eveningShiftTalkSeconds: 0,
                earlyEveningCallsCount: 0,
                earlyEveningTalkSeconds: 0,
                finalHourCallsCount: 0,
                finalHourTalkSeconds: 0,
            };
            responderAccMap.set(mergeKey, rAcc);
        }

        rAcc.totalCalls += 1;
        rAcc.totalTalkSeconds += dur;
        const rBucket = rAcc.hours[hour];
        rBucket.calls += 1;
        rBucket.talkSeconds += dur;
        rBucket.uniquePhones.add(phone10);

        if (isEveningShift) {
            rBucket.eveningShiftCalls += 1;
            rBucket.eveningShiftTalkSeconds += dur;

            eveningShiftTotalCalls += 1;
            eveningShiftTotalTalkSeconds += dur;
            rAcc.eveningShiftCallsCount += 1;
            rAcc.eveningShiftTalkSeconds += dur;

            if (isFinalHour) {
                rBucket.finalHourCalls += 1;
                rBucket.finalHourTalkSeconds += dur;

                finalHourTotalCalls += 1;
                finalHourTotalTalkSeconds += dur;
                rAcc.finalHourCallsCount += 1;
                rAcc.finalHourTalkSeconds += dur;
            } else {
                rAcc.earlyEveningCallsCount += 1;
                rAcc.earlyEveningTalkSeconds += dur;
            }

            recentEveningShiftCalls.push({
                id: eventId,
                timestampMs: tsMs,
                responderKey: resolved.normalizedKey,
                responderName: resolved.name,
                customerName: customerInfo.name,
                customerPhone: formatPhoneDisplay(customerInfo.rawPhone),
                callTime: rawCallTime,
                fullDateLabel: formatDateFaShort(tsMs),
                timeLabel: `${toFaTwoDigits(hour)}:${toFaTwoDigits(minute)}`,
                durationSeconds: dur,
                durationFormatted: formatMinutesSeconds(dur),
                isFinalHour,
            });
        }

        if (offType) {
            rBucket.offHoursCalls += 1;
            rBucket.offHoursTalkSeconds += dur;

            offHoursTotalCalls += 1;
            offHoursTotalTalkSeconds += dur;
            rAcc.offHoursCallsCount += 1;
            rAcc.offHoursTalkSeconds += dur;

            if (offType === 'before_work') {
                offHoursBeforeWorkCalls += 1;
                offHoursBeforeWorkTalkSeconds += dur;
                rAcc.beforeWorkCallsCount += 1;
                rAcc.beforeWorkTalkSeconds += dur;
            } else {
                offHoursAfterWorkCalls += 1;
                offHoursAfterWorkTalkSeconds += dur;
                rAcc.afterWorkCallsCount += 1;
                rAcc.afterWorkTalkSeconds += dur;
            }

            if (tsMs >= rAcc.latestOffHoursMs) {
                rAcc.latestOffHoursMs = tsMs;
                rAcc.latestOffHoursCallTime = rawCallTime;
            }

            recentOffHoursCalls.push({
                id: eventId,
                timestampMs: tsMs,
                responderKey: resolved.normalizedKey,
                responderName: resolved.name,
                customerName: customerInfo.name,
                customerPhone: formatPhoneDisplay(customerInfo.rawPhone),
                callTime: rawCallTime,
                fullDateLabel: formatDateFaShort(tsMs),
                timeLabel: `${toFaTwoDigits(hour)}:${toFaTwoDigits(minute)}`,
                durationSeconds: dur,
                durationFormatted: formatMinutesSeconds(dur),
                periodType: offType,
            });
        }
    };

    distinctPhonesMap.forEach((customerInfo, phone10) => {
        const rawLogs = telephonyLogsByPhone10[phone10];
        const isLoaded = Array.isArray(rawLogs);

        const phoneMatchedVoip = isLoaded
            ? rawLogs.filter((log) => {
                  const op10 = normalizePhone10(log.operator);
                  const dest10 = normalizePhone10(log.destination);
                  const caller10 = normalizePhone10((log as any).callerNumber);
                  const callee10 = normalizePhone10((log as any).calleeNumber);
                  const custField10 = normalizePhone10((log as any).customerNumber);
                  const hasAny = Boolean(op10 || dest10 || caller10 || callee10 || custField10);
                  if (!hasAny) return true;
                  return (
                      op10 === phone10 ||
                      dest10 === phone10 ||
                      caller10 === phone10 ||
                      callee10 === phone10 ||
                      custField10 === phone10
                  );
              })
            : [];

        const filteredVoip = hasActiveDateRange
            ? phoneMatchedVoip.filter((log) =>
                  isTimestampInDateRange(log.callTime || log.created_at, dateRange)
              )
            : phoneMatchedVoip;

        const groups = groupTelephonyCallsByCid(filteredVoip);

        if (groups.length > 0) {
            groups.forEach((group) => {
                group.answeredLegs.forEach((leg, legIdx) => {
                    const dur = getTelephonyDurationSeconds(leg);
                    const callTime = leg.callTime || leg.created_at || '';
                    const rawResponder = extractResponderIdentifier(leg, customerInfo.rawPhone);
                    const resolved = resolveTelephonyResponderName(rawResponder, staffUsers, aliases);
                    const mergeKey = getResponderMergeKey(resolved);
                    const sig = `${phone10}|${group.cidKey}|${mergeKey}|${dur}|${callTime}`;
                    if (seenLegSignatures.has(sig)) return;
                    seenLegSignatures.add(sig);

                    recordEvent(
                        `${phone10}_${group.cidKey}_${leg.id || legIdx}`,
                        callTime,
                        phone10,
                        customerInfo,
                        dur,
                        resolved
                    );
                });
            });
        } else if (isLoaded) {
            const matchingCrm = crmCallsByPhone10.get(phone10) || [];
            matchingCrm.forEach((c, idx) => {
                const dur = Number(c.duration ?? (c as any).callDuration) || 0;
                const isAns =
                    dur > ANSWERED_CALL_MIN_SECONDS || (c.callStatus === 'SUCCESSFUL' && dur > 0);
                if (!isAns) return;
                const rawAgent = c.agentName || (c as any).destination || c.followUpPhone || 'نامشخص';
                const resolved = resolveTelephonyResponderName(rawAgent, staffUsers, aliases);
                recordEvent(
                    `crm_${phone10}_${c.id || idx}`,
                    c.timestamp || '',
                    phone10,
                    customerInfo,
                    dur,
                    resolved
                );
            });
        }
    });

    const mapHoursToStats = (hoursArr: InternalHourAcc[]): HourlyBucketStat[] =>
        hoursArr.map((h, hour) => ({
            hour,
            hourLabel: formatHourShortFa(hour),
            rangeLabel: formatHourRangeFa(hour),
            answeredCalls: h.calls,
            totalTalkSeconds: h.talkSeconds,
            totalTalkMinutes: Math.round((h.talkSeconds / 60) * 10) / 10,
            totalTalkFormatted: formatMinutesSeconds(h.talkSeconds),
            uniqueCustomersCount: h.uniquePhones.size,
            isOffHoursBucket: hour <= 8 || hour >= 20,
            offHoursCalls: h.offHoursCalls,
            offHoursTalkSeconds: h.offHoursTalkSeconds,
            isEveningShiftBucket: hour >= 17 && hour <= 19,
            eveningShiftCalls: h.eveningShiftCalls,
            eveningShiftTalkSeconds: h.eveningShiftTalkSeconds,
            isFinalHourBucket: hour === 19,
            finalHourCalls: h.finalHourCalls,
            finalHourTalkSeconds: h.finalHourTalkSeconds,
        }));

    const hourlyDistribution = mapHoursToStats(globalHours);

    const activeGlobalHours = hourlyDistribution.filter((h) => h.answeredCalls > 0 || h.totalTalkSeconds > 0);
    const byGlobalCalls = [...activeGlobalHours].sort((a, b) =>
        b.answeredCalls !== a.answeredCalls
            ? b.answeredCalls - a.answeredCalls
            : b.totalTalkSeconds - a.totalTalkSeconds
    );
    const byGlobalTalk = [...activeGlobalHours].sort((a, b) =>
        b.totalTalkSeconds !== a.totalTalkSeconds
            ? b.totalTalkSeconds - a.totalTalkSeconds
            : b.answeredCalls - a.answeredCalls
    );

    const dailyPeakHours: DailyPeakHourItem[] = Array.from(dayAccMap.entries())
        .sort((a, b) => b[1].timestampMs - a[1].timestampMs)
        .map(([dateKey, d]) => {
            let bestHour: number | null = null;
            let bestCalls = 0;
            let bestTalk = 0;

            d.hours.forEach((h, hr) => {
                if (h.calls <= 0 && h.talkSeconds <= 0) return;
                if (
                    bestHour === null ||
                    h.calls > bestCalls ||
                    (h.calls === bestCalls && h.talkSeconds > bestTalk)
                ) {
                    bestHour = hr;
                    bestCalls = h.calls;
                    bestTalk = h.talkSeconds;
                }
            });

            let topResponderAtPeak: string | null = null;
            if (bestHour !== null) {
                const respList = Array.from(d.hours[bestHour].responderCounts.values()).sort((a, b) =>
                    b.calls !== a.calls ? b.calls - a.calls : b.talkSeconds - a.talkSeconds
                );
                topResponderAtPeak = respList[0]?.name || null;
            }

            return {
                dateKey,
                timestampMs: d.timestampMs,
                fullDateLabel: formatDateFaShort(d.timestampMs),
                weekdayLabel: formatWeekdayFaShort(d.timestampMs),
                totalAnsweredCalls: d.totalCalls,
                totalTalkSeconds: d.totalTalkSeconds,
                totalTalkFormatted: formatMinutesSeconds(d.totalTalkSeconds),
                peakHour: bestHour,
                peakHourRangeLabel: bestHour !== null ? formatHourRangeFa(bestHour) : '-',
                peakHourCalls: bestCalls,
                peakHourTalkSeconds: bestTalk,
                peakHourTalkFormatted: formatMinutesSeconds(bestTalk),
                offHoursCalls: d.offHoursCalls,
                offHoursTalkSeconds: d.offHoursTalkSeconds,
                offHoursTalkFormatted: formatMinutesSeconds(d.offHoursTalkSeconds),
                eveningShiftCalls: d.eveningShiftCalls,
                eveningShiftTalkSeconds: d.eveningShiftTalkSeconds,
                eveningShiftTalkFormatted: formatMinutesSeconds(d.eveningShiftTalkSeconds),
                finalHourCalls: d.finalHourCalls,
                finalHourTalkSeconds: d.finalHourTalkSeconds,
                finalHourTalkFormatted: formatMinutesSeconds(d.finalHourTalkSeconds),
                topResponderAtPeak,
            };
        });

    const sortedResponderAccs = Array.from(responderAccMap.values()).sort((a, b) => {
        if (b.totalCalls !== a.totalCalls) return b.totalCalls - a.totalCalls;
        return b.totalTalkSeconds - a.totalTalkSeconds;
    });

    const responders: ResponderHourlyProfile[] = sortedResponderAccs.map((r, idx) => {
        const hourly = mapHoursToStats(r.hours);
        const activeHours = hourly.filter((h) => h.answeredCalls > 0 || h.totalTalkSeconds > 0);

        const sortedByCalls = [...activeHours].sort((a, b) =>
            b.answeredCalls !== a.answeredCalls
                ? b.answeredCalls - a.answeredCalls
                : b.totalTalkSeconds - a.totalTalkSeconds
        );
        const sortedByTalk = [...activeHours].sort((a, b) =>
            b.totalTalkSeconds !== a.totalTalkSeconds
                ? b.totalTalkSeconds - a.totalTalkSeconds
                : b.answeredCalls - a.answeredCalls
        );

        const peakC = sortedByCalls[0] || null;
        const peakT = sortedByTalk[0] || null;

        const topHours = sortedByCalls.slice(0, 3).map((h) => ({
            hour: h.hour,
            rangeLabel: h.rangeLabel,
            calls: h.answeredCalls,
            talkSeconds: h.totalTalkSeconds,
            talkFormatted: h.totalTalkFormatted,
            sharePercent:
                r.totalCalls > 0 ? roundPercent((h.answeredCalls / r.totalCalls) * 100) : 0,
        }));

        return {
            key: r.key,
            mergeKey: r.mergeKey,
            seriesId: `hr_${idx}`,
            name: r.name,
            rawIdentifier: r.rawIdentifier,
            rawFormatted: r.rawFormatted,
            isNameResolved: r.isNameResolved,
            color: TREND_SERIES_COLORS[idx % TREND_SERIES_COLORS.length],
            totalAnsweredCalls: r.totalCalls,
            totalTalkSeconds: r.totalTalkSeconds,
            totalTalkFormatted: formatMinutesSeconds(r.totalTalkSeconds),
            peakHourByCalls: peakC ? peakC.hour : null,
            peakHourByCallsLabel: peakC ? peakC.rangeLabel : '-',
            peakHourByCallsCount: peakC ? peakC.answeredCalls : 0,
            peakHourByTalk: peakT ? peakT.hour : null,
            peakHourByTalkLabel: peakT ? peakT.rangeLabel : '-',
            peakHourByTalkFormatted: peakT ? peakT.totalTalkFormatted : '-',
            topHours,
            hourly,
            offHoursCallsCount: r.offHoursCallsCount,
            offHoursTalkSeconds: r.offHoursTalkSeconds,
            offHoursTalkFormatted: formatMinutesSeconds(r.offHoursTalkSeconds),
            offHoursCallsShareOfOwnPercent:
                r.totalCalls > 0 ? roundPercent((r.offHoursCallsCount / r.totalCalls) * 100) : 0,
            offHoursShareOfTeamCallsPercent:
                offHoursTotalCalls > 0
                    ? roundPercent((r.offHoursCallsCount / offHoursTotalCalls) * 100)
                    : 0,
            offHoursShareOfTeamTalkPercent:
                offHoursTotalTalkSeconds > 0
                    ? roundPercent((r.offHoursTalkSeconds / offHoursTotalTalkSeconds) * 100)
                    : 0,
            beforeWorkCallsCount: r.beforeWorkCallsCount,
            beforeWorkTalkSeconds: r.beforeWorkTalkSeconds,
            beforeWorkTalkFormatted: formatMinutesSeconds(r.beforeWorkTalkSeconds),
            afterWorkCallsCount: r.afterWorkCallsCount,
            afterWorkTalkSeconds: r.afterWorkTalkSeconds,
            afterWorkTalkFormatted: formatMinutesSeconds(r.afterWorkTalkSeconds),
            latestOffHoursCallTime: r.latestOffHoursCallTime,
            eveningShiftCallsCount: r.eveningShiftCallsCount,
            eveningShiftTalkSeconds: r.eveningShiftTalkSeconds,
            eveningShiftTalkFormatted: formatMinutesSeconds(r.eveningShiftTalkSeconds),
            eveningShiftCallsShareOfOwnPercent:
                r.totalCalls > 0 ? roundPercent((r.eveningShiftCallsCount / r.totalCalls) * 100) : 0,
            eveningShiftShareOfTeamCallsPercent:
                eveningShiftTotalCalls > 0
                    ? roundPercent((r.eveningShiftCallsCount / eveningShiftTotalCalls) * 100)
                    : 0,
            eveningShiftShareOfTeamTalkPercent:
                eveningShiftTotalTalkSeconds > 0
                    ? roundPercent((r.eveningShiftTalkSeconds / eveningShiftTotalTalkSeconds) * 100)
                    : 0,
            earlyEveningCallsCount: r.earlyEveningCallsCount,
            earlyEveningTalkSeconds: r.earlyEveningTalkSeconds,
            earlyEveningTalkFormatted: formatMinutesSeconds(r.earlyEveningTalkSeconds),
            finalHourCallsCount: r.finalHourCallsCount,
            finalHourTalkSeconds: r.finalHourTalkSeconds,
            finalHourTalkFormatted: formatMinutesSeconds(r.finalHourTalkSeconds),
            finalHourCallsShareOfOwnPercent:
                r.totalCalls > 0 ? roundPercent((r.finalHourCallsCount / r.totalCalls) * 100) : 0,
            finalHourShareOfTeamCallsPercent:
                finalHourTotalCalls > 0
                    ? roundPercent((r.finalHourCallsCount / finalHourTotalCalls) * 100)
                    : 0,
            finalHourShareOfTeamTalkPercent:
                finalHourTotalTalkSeconds > 0
                    ? roundPercent((r.finalHourTalkSeconds / finalHourTotalTalkSeconds) * 100)
                    : 0,
        };
    });

    const offHoursRespondersByCalls = responders
        .filter((r) => r.offHoursCallsCount > 0 || r.offHoursTalkSeconds > 0)
        .sort((a, b) =>
            b.offHoursCallsCount !== a.offHoursCallsCount
                ? b.offHoursCallsCount - a.offHoursCallsCount
                : b.offHoursTalkSeconds - a.offHoursTalkSeconds
        );

    const offHoursRespondersByTalk = responders
        .filter((r) => r.offHoursCallsCount > 0 || r.offHoursTalkSeconds > 0)
        .sort((a, b) =>
            b.offHoursTalkSeconds !== a.offHoursTalkSeconds
                ? b.offHoursTalkSeconds - a.offHoursTalkSeconds
                : b.offHoursCallsCount - a.offHoursCallsCount
        );

    const eveningShiftRespondersByCalls = responders
        .filter((r) => r.eveningShiftCallsCount > 0 || r.eveningShiftTalkSeconds > 0)
        .sort((a, b) =>
            b.eveningShiftCallsCount !== a.eveningShiftCallsCount
                ? b.eveningShiftCallsCount - a.eveningShiftCallsCount
                : b.eveningShiftTalkSeconds - a.eveningShiftTalkSeconds
        );

    const eveningShiftRespondersByTalk = responders
        .filter((r) => r.eveningShiftCallsCount > 0 || r.eveningShiftTalkSeconds > 0)
        .sort((a, b) =>
            b.eveningShiftTalkSeconds !== a.eveningShiftTalkSeconds
                ? b.eveningShiftTalkSeconds - a.eveningShiftTalkSeconds
                : b.eveningShiftCallsCount - a.eveningShiftCallsCount
        );

    const finalHourRespondersByCalls = responders
        .filter((r) => r.finalHourCallsCount > 0 || r.finalHourTalkSeconds > 0)
        .sort((a, b) =>
            b.finalHourCallsCount !== a.finalHourCallsCount
                ? b.finalHourCallsCount - a.finalHourCallsCount
                : b.finalHourTalkSeconds - a.finalHourTalkSeconds
        );

    const finalHourRespondersByTalk = responders
        .filter((r) => r.finalHourCallsCount > 0 || r.finalHourTalkSeconds > 0)
        .sort((a, b) =>
            b.finalHourTalkSeconds !== a.finalHourTalkSeconds
                ? b.finalHourTalkSeconds - a.finalHourTalkSeconds
                : b.finalHourCallsCount - a.finalHourCallsCount
        );

    recentOffHoursCalls.sort((a, b) => b.timestampMs - a.timestampMs);
    recentEveningShiftCalls.sort((a, b) => b.timestampMs - a.timestampMs);

    return {
        periodLabel,
        totalAnsweredCallsWithTime,
        totalTalkSecondsWithTime,
        totalTalkFormatted: formatMinutesSeconds(totalTalkSecondsWithTime),
        periodPeakHourByCalls: byGlobalCalls[0] || null,
        periodPeakHourByTalk: byGlobalTalk[0] || null,
        topPeriodHours: byGlobalCalls.slice(0, 3),
        hourlyDistribution,
        dailyPeakHours,
        responders,
        offHoursTotalCalls,
        offHoursTotalTalkSeconds,
        offHoursTotalTalkFormatted: formatMinutesSeconds(offHoursTotalTalkSeconds),
        offHoursCallsPercent:
            totalAnsweredCallsWithTime > 0
                ? roundPercent((offHoursTotalCalls / totalAnsweredCallsWithTime) * 100)
                : 0,
        offHoursBeforeWorkCalls,
        offHoursBeforeWorkTalkSeconds,
        offHoursBeforeWorkTalkFormatted: formatMinutesSeconds(offHoursBeforeWorkTalkSeconds),
        offHoursAfterWorkCalls,
        offHoursAfterWorkTalkSeconds,
        offHoursAfterWorkTalkFormatted: formatMinutesSeconds(offHoursAfterWorkTalkSeconds),
        topOffHoursCallsResponder: offHoursRespondersByCalls[0] || null,
        topOffHoursTalkResponder: offHoursRespondersByTalk[0] || null,
        offHoursRespondersRanking: offHoursRespondersByCalls,
        recentOffHoursCalls: recentOffHoursCalls.slice(0, 100),
        eveningShiftTotalCalls,
        eveningShiftTotalTalkSeconds,
        eveningShiftTotalTalkFormatted: formatMinutesSeconds(eveningShiftTotalTalkSeconds),
        eveningShiftCallsPercent:
            totalAnsweredCallsWithTime > 0
                ? roundPercent((eveningShiftTotalCalls / totalAnsweredCallsWithTime) * 100)
                : 0,
        topEveningShiftCallsResponder: eveningShiftRespondersByCalls[0] || null,
        topEveningShiftTalkResponder: eveningShiftRespondersByTalk[0] || null,
        eveningShiftRespondersRanking: eveningShiftRespondersByCalls,
        recentEveningShiftCalls: recentEveningShiftCalls.slice(0, 120),
        finalHourTotalCalls,
        finalHourTotalTalkSeconds,
        finalHourTotalTalkFormatted: formatMinutesSeconds(finalHourTotalTalkSeconds),
        finalHourCallsPercent:
            totalAnsweredCallsWithTime > 0
                ? roundPercent((finalHourTotalCalls / totalAnsweredCallsWithTime) * 100)
                : 0,
        topFinalHourCallsResponder: finalHourRespondersByCalls[0] || null,
        topFinalHourTalkResponder: finalHourRespondersByTalk[0] || null,
        finalHourRespondersRanking: finalHourRespondersByCalls,
    };
};

export interface NormalizedReportCallLog {
    id: string;
    cid?: string;
    userId?: number;
    customerNumber: string;
    customerFormatted: string;
    customerPhone10: string;
    customerName: string;
    agentName: string;
    responderKey: string;
    callType: 'INBOUND' | 'OUTBOUND';
    callStatus: 'SUCCESSFUL' | 'MISSED' | 'NO_ANSWER' | 'BUSY' | 'REJECTED';
    isAnswered: boolean;
    isNew: boolean;
    durationSec: number;
    waitSec: number;
    timestamp: string;
    timestampMs: number | null;
    dateDisplay: string;
    queueName: string;
    disconnectionCause: string;
    notes: string;
    source: 'voip' | 'crm';
}

const translateDisconnectionCauseFa = (cause?: string | null): string => {
    const clean = String(cause || '').trim().toUpperCase();
    if (!clean) return '';
    switch (clean) {
        case 'NORMAL_CLEARING':
            return 'پایان عادی مکالمه';
        case 'NO_ANSWER':
        case 'NO_USER_RESPONSE':
            return 'پاسخ داده نشد';
        case 'USER_BUSY':
            return 'مشغول';
        case 'CALL_REJECTED':
            return 'تماس رد شد';
        case 'ORIGINATOR_CANCEL':
            return 'لغو توسط تماس‌گیرنده';
        case 'UNALLOCATED_NUMBER':
        case 'CHAN_UNAVAILABLE':
            return 'خط در دسترس نبود';
        default:
            return String(cause || '');
    }
};

const formatReportDateTimeFa = (timestampMs: number | null, fallbackStr: string): string => {
    if (timestampMs !== null && Number.isFinite(timestampMs)) {
        try {
            const d = new Date(timestampMs);
            const datePart = new Intl.DateTimeFormat('fa-IR', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).format(d);
            const timePart = new Intl.DateTimeFormat('fa-IR', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
            }).format(d);
            return `${datePart} - ${timePart}`;
        } catch {
            // fallback
        }
    }
    return fallbackStr || '-';
};

const mapVoipCauseToStatus = (
    cause?: string | null,
    isAnswered?: boolean
): 'SUCCESSFUL' | 'MISSED' | 'NO_ANSWER' | 'BUSY' | 'REJECTED' => {
    if (isAnswered) return 'SUCCESSFUL';
    const clean = String(cause || '').trim().toUpperCase();
    if (clean.includes('BUSY')) return 'BUSY';
    if (clean.includes('REJECT')) return 'REJECTED';
    if (clean.includes('NO_ANSWER') || clean.includes('NO_USER')) return 'NO_ANSWER';
    return 'MISSED';
};

export const normalizeReportCallLogs = (
    rawCallLogs: any[] = [],
    telephonyLogsByPhone10: Record<string, TelephonyCallLog[]> = {},
    users: User[] = [],
    staffUsers: StaffUser[] = [],
    customAliases?: Record<string, string>
): NormalizedReportCallLog[] => {
    const aliases = customAliases ?? getResponderAliases();

    const userByPhone10 = new Map<string, User>();
    const userById = new Map<number, User>();
    users.forEach((u) => {
        if (u.id) userById.set(Number(u.id), u);
        const p10 = normalizePhone10(u.Number);
        if (p10 && !userByPhone10.has(p10)) userByPhone10.set(p10, u);
    });

    const staffPhones10 = new Set<string>();
    staffUsers.forEach((s) => {
        const p10 = normalizePhone10(s.mobile);
        if (p10) staffPhones10.add(p10);
    });

    // Separate pure CRM logs vs VoIP telephony logs
    const crmOnlyRows: any[] = [];
    const voipRows: { log: TelephonyCallLog; hintPhone10?: string }[] = [];

    (rawCallLogs || []).forEach((item) => {
        if (!item || typeof item !== 'object' || Object.keys(item).length === 0) return;
        const looksLikeVoip =
            item.cid !== undefined ||
            item.callTime !== undefined ||
            item.callDuration !== undefined ||
            item.waitingTime !== undefined ||
            item.disconnectionCause !== undefined ||
            (item.operator !== undefined && item.destination !== undefined);
        if (looksLikeVoip) {
            voipRows.push({ log: item as TelephonyCallLog });
        } else {
            crmOnlyRows.push(item);
        }
    });

    Object.entries(telephonyLogsByPhone10 || {}).forEach(([hintPhone10, logs]) => {
        if (!Array.isArray(logs)) return;
        logs.forEach((log) => {
            if (!log || typeof log !== 'object' || Object.keys(log).length === 0) return;
            voipRows.push({ log, hintPhone10 });
        });
    });

    // Deduplicate & group VoIP rows by cid or id/signature
    const seenVoipRowIds = new Set<string>();
    const uniqueVoipEntries: { log: TelephonyCallLog; hintPhone10?: string }[] = [];
    voipRows.forEach((entry) => {
        const l = entry.log as any;
        const idStr = l.id !== undefined && l.id !== null ? String(l.id).trim() : '';
        if (idStr) {
            if (seenVoipRowIds.has(idStr)) return;
            seenVoipRowIds.add(idStr);
        }
        uniqueVoipEntries.push(entry);
    });

    const cidGroups = new Map<string, { log: TelephonyCallLog; hintPhone10?: string }[]>();
    uniqueVoipEntries.forEach((entry, idx) => {
        const cid = entry.log.cid ? String(entry.log.cid).trim() : '';
        const key = cid ? `cid:${cid}` : `row:${entry.log.id || idx}`;
        const list = cidGroups.get(key);
        if (list) list.push(entry);
        else cidGroups.set(key, [entry]);
    });

    const normalized: NormalizedReportCallLog[] = [];
    const seenFinalKeys = new Set<string>();

    // 1. Convert grouped VoIP calls
    cidGroups.forEach((entries, cidKey) => {
        const groupLogs = entries.map((e) => e.log);
        const hintPhone10 = entries.find((e) => e.hintPhone10)?.hintPhone10 || '';
        const answeredLegs = groupLogs.filter(
            (l) =>
                getTelephonyDurationSeconds(l) > ANSWERED_CALL_MIN_SECONDS ||
                (getTelephonyDurationSeconds(l) > 0 &&
                    String(l.disconnectionCause || '').toUpperCase() === 'NORMAL_CLEARING')
        );
        const isAnswered = answeredLegs.length > 0;
        const primary = isAnswered ? answeredLegs[0] : groupLogs[0];
        const durationSec = isAnswered
            ? answeredLegs.reduce((sum, l) => sum + getTelephonyDurationSeconds(l), 0)
            : getTelephonyDurationSeconds(primary);
        const waitSec = groupLogs.reduce((m, l) => Math.max(m, getTelephonyWaitingSeconds(l)), 0);

        const rawTs = (primary as any).callTime || (primary as any).created_at || (primary as any).timestamp || '';
        const timestampMs = parseFlexibleDateMs(rawTs);
        const dir = getTelephonyDirection(primary);
        const callType: 'INBOUND' | 'OUTBOUND' = dir === 'OUTBOUND' ? 'OUTBOUND' : 'INBOUND';

        const op = String((primary as any).operator ?? (primary as any).callerNumber ?? '').trim();
        const dest = String((primary as any).destination ?? (primary as any).calleeNumber ?? '').trim();
        const expCust = String((primary as any).customerNumber ?? '').trim();
        const op10 = normalizePhone10(op);
        const dest10 = normalizePhone10(dest);
        const exp10 = normalizePhone10(expCust);

        let customerPhone = '';
        if (exp10) {
            customerPhone = expCust;
        } else if (hintPhone10 && (op10 === hintPhone10 || dest10 === hintPhone10)) {
            customerPhone = op10 === hintPhone10 ? op : dest;
        } else if (op10 && userByPhone10.has(op10) && !userByPhone10.has(dest10)) {
            customerPhone = op;
        } else if (dest10 && userByPhone10.has(dest10) && !userByPhone10.has(op10)) {
            customerPhone = dest;
        } else if (op10 && staffPhones10.has(op10) && !staffPhones10.has(dest10)) {
            customerPhone = dest || op;
        } else if (dest10 && staffPhones10.has(dest10) && !staffPhones10.has(op10)) {
            customerPhone = op || dest;
        } else if (callType === 'OUTBOUND') {
            customerPhone = dest || op;
        } else {
            customerPhone = op || dest;
        }

        const customerPhone10 = normalizePhone10(customerPhone) || hintPhone10;
        const matchedUser =
            (customerPhone10 ? userByPhone10.get(customerPhone10) : undefined) ||
            ((primary as any).userId ? userById.get(Number((primary as any).userId)) : undefined);

        const rawResponder = extractResponderIdentifier(primary, customerPhone);
        const resolvedResponder = resolveTelephonyResponderName(rawResponder, staffUsers, aliases);
        const explicitAgent = String((primary as any).agentName || '').trim();
        const agentName =
            explicitAgent && !/^\d+$/.test(explicitAgent)
                ? explicitAgent
                : resolvedResponder.name || 'سیستم خودکار';

        const causeRaw = String(primary.disconnectionCause || '').trim();
        const causeFa = translateDisconnectionCauseFa(causeRaw);
        const queueName = String(primary.queueName || '').trim();
        const notes = String((primary as any).notes || '').trim() ||
            [queueName ? `صف: ${queueName}` : '', causeFa].filter(Boolean).join(' • ');

        const callStatus = (primary as any).callStatus
            ? ((primary as any).callStatus as NormalizedReportCallLog['callStatus'])
            : mapVoipCauseToStatus(causeRaw, isAnswered);

        const item: NormalizedReportCallLog = {
            id: String(primary.id || cidKey),
            cid: primary.cid ? String(primary.cid) : undefined,
            userId: matchedUser?.id ?? ((primary as any).userId ? Number((primary as any).userId) : undefined),
            customerNumber: customerPhone || 'ناشناس',
            customerFormatted: customerPhone ? formatPhoneDisplay(customerPhone) : 'ناشناس',
            customerPhone10,
            customerName: String((primary as any).customerName || '').trim() || matchedUser?.FullName || '',
            agentName,
            responderKey: resolvedResponder.normalizedKey,
            callType,
            callStatus,
            isAnswered,
            isNew: !isAnswered,
            durationSec,
            waitSec,
            timestamp: rawTs,
            timestampMs,
            dateDisplay: formatReportDateTimeFa(timestampMs, rawTs),
            queueName,
            disconnectionCause: causeRaw,
            notes,
            source: 'voip',
        };

        const dedupSig = item.cid
            ? `cid:${item.cid}`
            : `voip:${item.customerPhone10}|${item.timestamp}|${item.durationSec}|${item.agentName}`;
        if (!seenFinalKeys.has(dedupSig)) {
            seenFinalKeys.add(dedupSig);
            normalized.push(item);
        }
    });

    // 2. Convert pure CRM call logs
    crmOnlyRows.forEach((raw, idx) => {
        const rawTs = String(raw.timestamp || raw.callTime || raw.created_at || raw.createdAt || '').trim();
        const timestampMs = parseFlexibleDateMs(rawTs);
        const durationSec = getTelephonyDurationSeconds(raw);
        const waitSec = getTelephonyWaitingSeconds(raw);
        const callStatus: NormalizedReportCallLog['callStatus'] =
            raw.callStatus || (durationSec > 0 ? 'SUCCESSFUL' : 'NO_ANSWER');
        const isAnswered = callStatus === 'SUCCESSFUL' || durationSec > 0;
        const callType: 'INBOUND' | 'OUTBOUND' =
            String(raw.callType || '').toUpperCase() === 'OUTBOUND' ? 'OUTBOUND' : 'INBOUND';

        const custNum = String(raw.customerNumber || raw.callerNumber || raw.calleeNumber || '').trim();
        const customerPhone10 = normalizePhone10(custNum);
        const matchedUser =
            (customerPhone10 ? userByPhone10.get(customerPhone10) : undefined) ||
            (raw.userId ? userById.get(Number(raw.userId)) : undefined);

        const rawAgent = String(raw.agentName || '').trim();
        const resolvedAgent = rawAgent ? resolveTelephonyResponderName(rawAgent, staffUsers, aliases) : null;

        const item: NormalizedReportCallLog = {
            id: String(raw.id || `crm-${idx}`),
            userId: matchedUser?.id ?? (raw.userId ? Number(raw.userId) : undefined),
            customerNumber: custNum || 'ناشناس',
            customerFormatted: custNum ? formatPhoneDisplay(custNum) : 'ناشناس',
            customerPhone10,
            customerName: String(raw.customerName || '').trim() || matchedUser?.FullName || '',
            agentName: resolvedAgent?.name || rawAgent || 'کاربر سیستم',
            responderKey: resolvedAgent?.normalizedKey || rawAgent.toLowerCase(),
            callType,
            callStatus,
            isAnswered,
            isNew: !isAnswered,
            durationSec,
            waitSec,
            timestamp: rawTs,
            timestampMs,
            dateDisplay: formatReportDateTimeFa(timestampMs, rawTs),
            queueName: String(raw.queueName || '').trim(),
            disconnectionCause: String(raw.disconnectionCause || '').trim(),
            notes: String(raw.notes || '').trim(),
            source: 'crm',
        };

        const dedupSig = `crm:${item.id}|${item.customerPhone10}|${item.timestamp}`;
        if (!seenFinalKeys.has(dedupSig)) {
            seenFinalKeys.add(dedupSig);
            normalized.push(item);
        }
    });

    normalized.sort((a, b) => {
        const ta = a.timestampMs ?? 0;
        const tb = b.timestampMs ?? 0;
        return tb - ta;
    });

    return normalized;
};

export interface UnansweredCallFollowUpInfo {
    timestampMs: number | null;
    dateDisplay: string;
    agentName: string;
    durationSec: number;
    callType: 'INBOUND' | 'OUTBOUND';
}

export interface UnansweredCallEntry extends NormalizedReportCallLog {
    matchedUser?: User;
    followedUpLater: boolean;
    followUpCall: UnansweredCallFollowUpInfo | null;
    hour: number | null;
    hasExplicitTime: boolean;
    isOffHours: boolean;
    offHoursType: 'before_work' | 'after_work' | null;
    workPeriodType: 'working_hours' | 'before_work' | 'after_work' | 'unknown';
    causeLabelFa: string;
}

export interface UnansweredCustomerSummary {
    key: string;
    phone10: string;
    customerFormatted: string;
    customerName: string;
    carModel: string;
    leadStatus?: string;
    matchedUser?: User;
    totalUnanswered: number;
    inboundUnanswered: number;
    outboundUnanswered: number;
    pendingFollowUpCount: number;
    followedUpLater: boolean;
    lastFollowUpCall: UnansweredCallFollowUpInfo | null;
    maxWaitSec: number;
    latestUnansweredAt: string;
    latestTimestampMs: number;
    lastAgentName: string;
    lastQueueName: string;
    lastCauseLabelFa: string;
}

export interface UnansweredHourlyPoint {
    hour: number;
    label: string;
    rangeLabel: string;
    total: number;
    inbound: number;
    outbound: number;
    pending: number;
    sharePercent: number;
    isOffHoursBucket: boolean;
}

export interface UnansweredShiftBucket {
    id: 'before_work' | 'morning' | 'afternoon' | 'evening' | 'final_hour' | 'after_work';
    label: string;
    timeRange: string;
    isOffHours: boolean;
    total: number;
    inbound: number;
    outbound: number;
    pending: number;
    sharePercent: number;
}

export interface UnansweredGroupBucket {
    name: string;
    total: number;
    inbound: number;
    outbound: number;
    pending: number;
    avgWaitSec: number;
}

export interface UnansweredCallsAnalyticsSummary {
    periodLabel: string;
    totalCallsInPeriod: number;
    totalUnanswered: number;
    unansweredRatePercent: number;
    inboundUnansweredCount: number;
    outboundUnansweredCount: number;
    pendingFollowUpCount: number;
    followedUpCount: number;
    recoveryRatePercent: number;
    uniqueCustomersCount: number;
    uniquePendingCustomersCount: number;
    callsWithTimeCount: number;
    workingHoursUnansweredCount: number;
    workingHoursInboundCount: number;
    workingHoursPendingCount: number;
    workingHoursPercent: number;
    offHoursUnansweredCount: number;
    offHoursInboundCount: number;
    offHoursPendingCount: number;
    offHoursPercent: number;
    beforeWorkUnansweredCount: number;
    beforeWorkPercent: number;
    afterWorkUnansweredCount: number;
    afterWorkPercent: number;
    avgWaitSec: number;
    maxWaitSec: number;
    statusBreakdown: Array<{
        status: NormalizedReportCallLog['callStatus'];
        label: string;
        count: number;
        color: string;
    }>;
    hourlyBreakdown: UnansweredHourlyPoint[];
    topUnansweredHours: UnansweredHourlyPoint[];
    peakUnansweredHour: UnansweredHourlyPoint | null;
    peakWorkingHour: UnansweredHourlyPoint | null;
    peakOffHoursHour: UnansweredHourlyPoint | null;
    shiftBreakdown: UnansweredShiftBucket[];
    queueBreakdown: UnansweredGroupBucket[];
    responderBreakdown: UnansweredGroupBucket[];
    calls: UnansweredCallEntry[];
    customerSummaries: UnansweredCustomerSummary[];
}

export const analyzeUnansweredCalls = (
    allNormalizedLogs: NormalizedReportCallLog[] = [],
    users: User[] = [],
    dateRange?: DateRangeMs | null
): UnansweredCallsAnalyticsSummary => {
    const hasActiveDateRange = Boolean(dateRange && (dateRange.startMs !== null || dateRange.endMs !== null));
    const periodLabel = (hasActiveDateRange && dateRange?.label) || 'همه زمان‌ها';

    const userByPhone10 = new Map<string, User>();
    const userById = new Map<number, User>();
    users.forEach((u) => {
        if (u.id) userById.set(Number(u.id), u);
        const p10 = normalizePhone10(u.Number);
        if (p10 && !userByPhone10.has(p10)) userByPhone10.set(p10, u);
    });

    // Build chronological index of answered calls by phone10 across ALL logs (to detect follow-ups after the missed call)
    const answeredByPhone10 = new Map<string, NormalizedReportCallLog[]>();
    allNormalizedLogs.forEach((c) => {
        if (!c.isAnswered || !c.customerPhone10) return;
        const list = answeredByPhone10.get(c.customerPhone10);
        if (list) list.push(c);
        else answeredByPhone10.set(c.customerPhone10, [c]);
    });
    answeredByPhone10.forEach((list) => {
        list.sort((a, b) => (a.timestampMs ?? 0) - (b.timestampMs ?? 0));
    });

    const periodAllCalls = hasActiveDateRange
        ? allNormalizedLogs.filter((c) => {
              if (c.timestampMs === null) return false;
              if (dateRange!.startMs !== null && c.timestampMs < dateRange!.startMs) return false;
              if (dateRange!.endMs !== null && c.timestampMs > dateRange!.endMs) return false;
              return true;
          })
        : allNormalizedLogs;

    const rawUnanswered = periodAllCalls.filter((c) => !c.isAnswered);

    let inboundUnansweredCount = 0;
    let outboundUnansweredCount = 0;
    let pendingFollowUpCount = 0;
    let followedUpCount = 0;
    let callsWithTimeCount = 0;
    let workingHoursUnansweredCount = 0;
    let workingHoursInboundCount = 0;
    let workingHoursPendingCount = 0;
    let offHoursUnansweredCount = 0;
    let offHoursInboundCount = 0;
    let offHoursPendingCount = 0;
    let beforeWorkUnansweredCount = 0;
    let afterWorkUnansweredCount = 0;
    let waitSum = 0;
    let waitSamples = 0;
    let maxWaitSec = 0;

    const statusCounts: Record<NormalizedReportCallLog['callStatus'], number> = {
        SUCCESSFUL: 0,
        NO_ANSWER: 0,
        MISSED: 0,
        BUSY: 0,
        REJECTED: 0,
    };

    const hourlyBuckets: UnansweredHourlyPoint[] = Array.from({ length: 24 }, (_, hour) => ({
        hour,
        label: formatHourShortFa(hour),
        rangeLabel: formatHourRangeFa(hour),
        total: 0,
        inbound: 0,
        outbound: 0,
        pending: 0,
        sharePercent: 0,
        isOffHoursBucket: hour <= 8 || hour >= 20,
    }));

    const shiftAccMap: Record<
        UnansweredShiftBucket['id'],
        Omit<UnansweredShiftBucket, 'sharePercent'>
    > = {
        before_work: {
            id: 'before_work',
            label: 'قبل از شروع کار نمایندگی',
            timeRange: '۰۰:۰۰ تا ۰۸:۳۰',
            isOffHours: true,
            total: 0,
            inbound: 0,
            outbound: 0,
            pending: 0,
        },
        morning: {
            id: 'morning',
            label: 'نوبت صبح',
            timeRange: '۰۸:۳۰ تا ۱۳:۰۰',
            isOffHours: false,
            total: 0,
            inbound: 0,
            outbound: 0,
            pending: 0,
        },
        afternoon: {
            id: 'afternoon',
            label: 'ظهر و بعدازظهر',
            timeRange: '۱۳:۰۰ تا ۱۷:۳۰',
            isOffHours: false,
            total: 0,
            inbound: 0,
            outbound: 0,
            pending: 0,
        },
        evening: {
            id: 'evening',
            label: 'نوبت عصر',
            timeRange: '۱۷:۳۰ تا ۱۹:۰۰',
            isOffHours: false,
            total: 0,
            inbound: 0,
            outbound: 0,
            pending: 0,
        },
        final_hour: {
            id: 'final_hour',
            label: 'ساعت پایانی کار',
            timeRange: '۱۹:۰۰ تا ۲۰:۰۰',
            isOffHours: false,
            total: 0,
            inbound: 0,
            outbound: 0,
            pending: 0,
        },
        after_work: {
            id: 'after_work',
            label: 'پس از پایان کار نمایندگی',
            timeRange: '۲۰:۰۰ تا ۲۴:۰۰',
            isOffHours: true,
            total: 0,
            inbound: 0,
            outbound: 0,
            pending: 0,
        },
    };

    const queueAcc = new Map<string, { total: number; inbound: number; outbound: number; pending: number; waitSum: number; waitSamples: number }>();
    const responderAcc = new Map<string, { total: number; inbound: number; outbound: number; pending: number; waitSum: number; waitSamples: number }>();
    const customerAcc = new Map<string, UnansweredCustomerSummary>();

    const entries: UnansweredCallEntry[] = rawUnanswered.map((c) => {
        const matchedUser =
            (c.userId ? userById.get(Number(c.userId)) : undefined) ||
            (c.customerPhone10 ? userByPhone10.get(c.customerPhone10) : undefined);

        // Find earliest answered call for this phone AFTER this unanswered call
        let followUpCall: UnansweredCallFollowUpInfo | null = null;
        if (c.customerPhone10) {
            const ansList = answeredByPhone10.get(c.customerPhone10);
            if (ansList && ansList.length > 0) {
                const match =
                    c.timestampMs !== null
                        ? ansList.find((a) => a.timestampMs !== null && a.timestampMs > c.timestampMs!)
                        : ansList[ansList.length - 1];
                if (match) {
                    followUpCall = {
                        timestampMs: match.timestampMs,
                        dateDisplay: match.dateDisplay,
                        agentName: match.agentName,
                        durationSec: match.durationSec,
                        callType: match.callType,
                    };
                }
            }
        }

        const followedUpLater = Boolean(followUpCall);
        if (followedUpLater) followedUpCount += 1;
        else pendingFollowUpCount += 1;

        if (c.callType === 'INBOUND') inboundUnansweredCount += 1;
        else outboundUnansweredCount += 1;

        if (statusCounts[c.callStatus] !== undefined) {
            statusCounts[c.callStatus] += 1;
        }

        if (c.waitSec > 0) {
            waitSum += c.waitSec;
            waitSamples += 1;
            if (c.waitSec > maxWaitSec) maxWaitSec = c.waitSec;
        }

        let hour: number | null = null;
        let isOffHours = false;
        let offHoursType: 'before_work' | 'after_work' | null = null;
        let workPeriodType: UnansweredCallEntry['workPeriodType'] = 'unknown';
        const hasExplicitTime =
            c.timestampMs !== null &&
            Number.isFinite(c.timestampMs) &&
            hasExplicitTimeComponent(c.timestamp || c.timestampMs);

        if (hasExplicitTime && c.timestampMs !== null) {
            callsWithTimeCount += 1;
            const d = new Date(c.timestampMs);
            hour = d.getHours();
            const minute = d.getMinutes();
            offHoursType = classifyOffHoursLocalTime(hour, minute);
            isOffHours = offHoursType !== null;

            if (offHoursType === 'before_work') {
                workPeriodType = 'before_work';
                offHoursUnansweredCount += 1;
                beforeWorkUnansweredCount += 1;
                if (c.callType === 'INBOUND') offHoursInboundCount += 1;
                if (!followedUpLater) offHoursPendingCount += 1;
            } else if (offHoursType === 'after_work') {
                workPeriodType = 'after_work';
                offHoursUnansweredCount += 1;
                afterWorkUnansweredCount += 1;
                if (c.callType === 'INBOUND') offHoursInboundCount += 1;
                if (!followedUpLater) offHoursPendingCount += 1;
            } else {
                workPeriodType = 'working_hours';
                workingHoursUnansweredCount += 1;
                if (c.callType === 'INBOUND') workingHoursInboundCount += 1;
                if (!followedUpLater) workingHoursPendingCount += 1;
            }

            // Shift classification
            const totalMin = hour * 60 + minute;
            let shiftId: UnansweredShiftBucket['id'];
            if (totalMin < 8 * 60 + 30) shiftId = 'before_work';
            else if (totalMin < 13 * 60) shiftId = 'morning';
            else if (totalMin < 17 * 60 + 30) shiftId = 'afternoon';
            else if (totalMin < 19 * 60) shiftId = 'evening';
            else if (totalMin < 20 * 60) shiftId = 'final_hour';
            else shiftId = 'after_work';

            const sBucket = shiftAccMap[shiftId];
            sBucket.total += 1;
            if (c.callType === 'INBOUND') sBucket.inbound += 1;
            else sBucket.outbound += 1;
            if (!followedUpLater) sBucket.pending += 1;

            const hb = hourlyBuckets[hour];
            if (hb) {
                hb.total += 1;
                if (c.callType === 'INBOUND') hb.inbound += 1;
                else hb.outbound += 1;
                if (!followedUpLater) hb.pending += 1;
            }
        }

        const causeLabelFa =
            translateDisconnectionCauseFa(c.disconnectionCause) ||
            (c.callStatus === 'NO_ANSWER'
                ? 'پاسخ داده نشد'
                : c.callStatus === 'BUSY'
                ? 'خط مشغول'
                : c.callStatus === 'REJECTED'
                ? 'تماس رد شد'
                : 'تماس از دست رفته');

        // Queue bucket
        const qName = c.queueName?.trim() || 'تماس مستقیم / بدون صف';
        const qEntry = queueAcc.get(qName) || { total: 0, inbound: 0, outbound: 0, pending: 0, waitSum: 0, waitSamples: 0 };
        qEntry.total += 1;
        if (c.callType === 'INBOUND') qEntry.inbound += 1;
        else qEntry.outbound += 1;
        if (!followedUpLater) qEntry.pending += 1;
        if (c.waitSec > 0) {
            qEntry.waitSum += c.waitSec;
            qEntry.waitSamples += 1;
        }
        queueAcc.set(qName, qEntry);

        // Responder / Extension bucket
        const rName = c.agentName?.trim() || 'سیستم خودکار';
        const rEntry = responderAcc.get(rName) || { total: 0, inbound: 0, outbound: 0, pending: 0, waitSum: 0, waitSamples: 0 };
        rEntry.total += 1;
        if (c.callType === 'INBOUND') rEntry.inbound += 1;
        else rEntry.outbound += 1;
        if (!followedUpLater) rEntry.pending += 1;
        if (c.waitSec > 0) {
            rEntry.waitSum += c.waitSec;
            rEntry.waitSamples += 1;
        }
        responderAcc.set(rName, rEntry);

        // Customer grouping
        const custKey = c.customerPhone10 || c.customerNumber || c.id;
        const existingCust = customerAcc.get(custKey);
        const callTs = c.timestampMs ?? 0;
        const resolvedName = c.customerName || matchedUser?.FullName || 'مشتری ناشناس';
        if (!existingCust) {
            customerAcc.set(custKey, {
                key: custKey,
                phone10: c.customerPhone10,
                customerFormatted: c.customerFormatted,
                customerName: resolvedName,
                carModel: matchedUser?.CarModel || '-',
                leadStatus: matchedUser?.leadStatus,
                matchedUser,
                totalUnanswered: 1,
                inboundUnanswered: c.callType === 'INBOUND' ? 1 : 0,
                outboundUnanswered: c.callType === 'OUTBOUND' ? 1 : 0,
                pendingFollowUpCount: followedUpLater ? 0 : 1,
                followedUpLater,
                lastFollowUpCall: followUpCall,
                maxWaitSec: c.waitSec,
                latestUnansweredAt: c.dateDisplay,
                latestTimestampMs: callTs,
                lastAgentName: rName,
                lastQueueName: qName,
                lastCauseLabelFa: causeLabelFa,
            });
        } else {
            existingCust.totalUnanswered += 1;
            if (c.callType === 'INBOUND') existingCust.inboundUnanswered += 1;
            else existingCust.outboundUnanswered += 1;
            if (!followedUpLater) {
                existingCust.pendingFollowUpCount += 1;
                existingCust.followedUpLater = false;
            }
            if (followUpCall && (!existingCust.lastFollowUpCall || (followUpCall.timestampMs ?? 0) > (existingCust.lastFollowUpCall.timestampMs ?? 0))) {
                existingCust.lastFollowUpCall = followUpCall;
            }
            if (c.waitSec > existingCust.maxWaitSec) existingCust.maxWaitSec = c.waitSec;
            if (callTs > existingCust.latestTimestampMs) {
                existingCust.latestTimestampMs = callTs;
                existingCust.latestUnansweredAt = c.dateDisplay;
                existingCust.lastAgentName = rName;
                existingCust.lastQueueName = qName;
                existingCust.lastCauseLabelFa = causeLabelFa;
            }
            if (!existingCust.matchedUser && matchedUser) {
                existingCust.matchedUser = matchedUser;
                existingCust.carModel = matchedUser.CarModel || '-';
                existingCust.leadStatus = matchedUser.leadStatus;
                if (matchedUser.FullName) existingCust.customerName = matchedUser.FullName;
            }
        }

        return {
            ...c,
            matchedUser,
            followedUpLater,
            followUpCall,
            hour,
            hasExplicitTime,
            isOffHours,
            offHoursType,
            workPeriodType,
            causeLabelFa,
        };
    });

    hourlyBuckets.forEach((h) => {
        h.sharePercent = callsWithTimeCount > 0 ? roundPercent((h.total / callsWithTimeCount) * 100) : 0;
    });

    const topUnansweredHours = [...hourlyBuckets]
        .filter((h) => h.total > 0)
        .sort((a, b) => (b.total !== a.total ? b.total - a.total : b.inbound - a.inbound));

    const peakUnansweredHour = topUnansweredHours[0] || null;
    const peakWorkingHour = topUnansweredHours.find((h) => h.hour >= 8 && h.hour <= 19) || null;
    const peakOffHoursHour = topUnansweredHours.find((h) => h.hour < 8 || h.hour >= 20) || null;

    const shiftBreakdown: UnansweredShiftBucket[] = (
        ['before_work', 'morning', 'afternoon', 'evening', 'final_hour', 'after_work'] as UnansweredShiftBucket['id'][]
    ).map((id) => {
        const b = shiftAccMap[id];
        return {
            ...b,
            sharePercent: callsWithTimeCount > 0 ? roundPercent((b.total / callsWithTimeCount) * 100) : 0,
        };
    });

    const customerSummaries = Array.from(customerAcc.values()).sort((a, b) => {
        const aPending = a.pendingFollowUpCount > 0 ? 1 : 0;
        const bPending = b.pendingFollowUpCount > 0 ? 1 : 0;
        if (bPending !== aPending) return bPending - aPending;
        if (b.inboundUnanswered !== a.inboundUnanswered) return b.inboundUnanswered - a.inboundUnanswered;
        if (b.totalUnanswered !== a.totalUnanswered) return b.totalUnanswered - a.totalUnanswered;
        return b.latestTimestampMs - a.latestTimestampMs;
    });

    const toGroupBuckets = (map: Map<string, { total: number; inbound: number; outbound: number; pending: number; waitSum: number; waitSamples: number }>): UnansweredGroupBucket[] =>
        Array.from(map.entries())
            .map(([name, val]) => ({
                name,
                total: val.total,
                inbound: val.inbound,
                outbound: val.outbound,
                pending: val.pending,
                avgWaitSec: val.waitSamples > 0 ? Math.round(val.waitSum / val.waitSamples) : 0,
            }))
            .sort((a, b) => b.total - a.total);

    const rawStatusBreakdown: UnansweredCallsAnalyticsSummary['statusBreakdown'] = [
        { status: 'NO_ANSWER', label: 'بدون پاسخ', count: statusCounts.NO_ANSWER, color: '#f59e0b' },
        { status: 'MISSED', label: 'از دست رفته', count: statusCounts.MISSED, color: '#f43f5e' },
        { status: 'BUSY', label: 'خط مشغول', count: statusCounts.BUSY, color: '#8b5cf6' },
        { status: 'REJECTED', label: 'رد شده', count: statusCounts.REJECTED, color: '#64748b' },
    ];
    const statusBreakdown = rawStatusBreakdown.filter((s) => s.count > 0);

    const totalUnanswered = entries.length;
    const totalCallsInPeriod = periodAllCalls.length;
    const uniquePendingCustomersCount = customerSummaries.filter((c) => c.pendingFollowUpCount > 0).length;

    return {
        periodLabel,
        totalCallsInPeriod,
        totalUnanswered,
        unansweredRatePercent: totalCallsInPeriod > 0 ? roundPercent((totalUnanswered / totalCallsInPeriod) * 100) : 0,
        inboundUnansweredCount,
        outboundUnansweredCount,
        pendingFollowUpCount,
        followedUpCount,
        recoveryRatePercent: totalUnanswered > 0 ? roundPercent((followedUpCount / totalUnanswered) * 100) : 0,
        uniqueCustomersCount: customerSummaries.length,
        uniquePendingCustomersCount,
        callsWithTimeCount,
        workingHoursUnansweredCount,
        workingHoursInboundCount,
        workingHoursPendingCount,
        workingHoursPercent: callsWithTimeCount > 0 ? roundPercent((workingHoursUnansweredCount / callsWithTimeCount) * 100) : 0,
        offHoursUnansweredCount,
        offHoursInboundCount,
        offHoursPendingCount,
        offHoursPercent: callsWithTimeCount > 0 ? roundPercent((offHoursUnansweredCount / callsWithTimeCount) * 100) : 0,
        beforeWorkUnansweredCount,
        beforeWorkPercent: callsWithTimeCount > 0 ? roundPercent((beforeWorkUnansweredCount / callsWithTimeCount) * 100) : 0,
        afterWorkUnansweredCount,
        afterWorkPercent: callsWithTimeCount > 0 ? roundPercent((afterWorkUnansweredCount / callsWithTimeCount) * 100) : 0,
        avgWaitSec: waitSamples > 0 ? Math.round(waitSum / waitSamples) : 0,
        maxWaitSec,
        statusBreakdown,
        hourlyBreakdown: hourlyBuckets,
        topUnansweredHours: topUnansweredHours.slice(0, 6),
        peakUnansweredHour,
        peakWorkingHour,
        peakOffHoursHour,
        shiftBreakdown,
        queueBreakdown: toGroupBuckets(queueAcc),
        responderBreakdown: toGroupBuckets(responderAcc),
        calls: entries,
        customerSummaries,
    };
};






import type { CrmCallLog, StaffUser, TelephonyCallLog } from '../types';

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
    } else {
        current[key] = cleanName;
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

export const analyzeCustomerCalls = (
    phoneNumber: string,
    telephonyLogs: TelephonyCallLog[] = [],
    staffUsers: StaffUser[] = [],
    customAliases?: Record<string, string>,
    crmCallLogs: CrmCallLog[] = []
): CustomerCallAnalyticsSummary => {
    const normalizedPhone = normalizeTo98Phone(phoneNumber);
    const formattedPhone = formatPhoneDisplay(phoneNumber || normalizedPhone);
    const cust10 = normalizePhone10(phoneNumber);
    const aliases = customAliases ?? getResponderAliases();

    // Filter telephony logs to ones relevant to this phone number when mixed lists are passed
    const relevantTelephonyLogs = (telephonyLogs || []).filter((log) => {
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
            const callTime = leg.callTime || leg.created_at || '';

            // Deduplicate identical duplicate leg echoes inside same cid
            const sig = `${group.cidKey}|${resolved.normalizedKey}|${dur}|${callTime}`;
            if (seenAnsweredLegSignatures.has(sig)) return;
            seenAnsweredLegSignatures.add(sig);

            totalTalkSeconds += dur;

            const existing = responderMap.get(resolved.normalizedKey);
            if (existing) {
                existing.answeredCallsCount += 1;
                existing.totalTalkSeconds += dur;
            } else {
                responderMap.set(resolved.normalizedKey, {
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
                const existing = responderMap.get(resolved.normalizedKey);
                if (existing) {
                    existing.answeredCallsCount += 1;
                    existing.totalTalkSeconds += dur;
                } else {
                    responderMap.set(resolved.normalizedKey, {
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
    };
};

export const formatPercentFa = (pct: number): string => {
    const rounded = Math.round((Number(pct) || 0) * 10) / 10;
    return `${rounded.toLocaleString('fa-IR')}٪`;
};

import type { Car, User } from '../types';
import { findKermanMotorProduct } from './kermanMotorResources';
import { KERMAN_MOTOR_PRODUCTS } from '../data/kermanMotorCatalog';
import { syncSingleItemToMysql } from '../services/mysqlAppStoreClient';

export type SurveyLinkType = 'delivery';

export interface SurveyTokenPayload {
    /** Unique token ID to make every link unique and prevent duplicates */
    tid: string;
    /** Survey type */
    t: SurveyLinkType;
    /** CRM customer numeric id (optional) */
    uid?: number;
    /** Customer mobile number (needed to link journal entry in CRM analytics) */
    ph?: string;
    /** Customer display name */
    nm?: string;
    /** Car model name */
    car?: string;
    /** Dealership display name */
    dn?: string;
    /** Creation timestamp (ms) */
    ts: number;
}

export interface DeliverySurveyScores {
    q1Speed: number;
    q2Process: number;
    q3Staff: number;
    q4Quality: number;
    q5Info: number;
    q6Facilities: number;
}

export interface SurveyDimensionMeta {
    key: keyof DeliverySurveyScores;
    label: string;
    shortLabel: string;
    journalLabel: string;
}

/**
 * Exact 6 delivery survey dimensions matching utils/customerSurveyAnalytics.ts
 * and pages/PollPage.tsx so submitted answers are automatically measurable.
 */
export const DELIVERY_SURVEY_DIMENSIONS: SurveyDimensionMeta[] = [
    {
        key: 'q1Speed',
        label: '۱. رضایت از سرعت خدمات نمایندگی',
        shortLabel: 'سرعت خدمات',
        journalLabel: 'سرعت خدمات نمایندگی',
    },
    {
        key: 'q2Process',
        label: '۲. رضایت از فرایند تحویل خودرو (مدارک، زمان، توضیحات هنگام تحویل)',
        shortLabel: 'فرایند تحویل',
        journalLabel: 'فرایند تحویل خودرو (مدارک، زمان و توضیحات)',
    },
    {
        key: 'q3Staff',
        label: '۳. رضایت از برخورد و پاسخگویی پرسنل نمایندگی',
        shortLabel: 'برخورد پرسنل',
        journalLabel: 'برخورد و پاسخگویی پرسنل نمایندگی',
    },
    {
        key: 'q4Quality',
        label: '۴. رضایت از سلامت و کیفیت خودرو تحویل‌شده',
        shortLabel: 'کیفیت خودرو',
        journalLabel: 'سلامت و کیفیت خودرو تحویل‌شده',
    },
    {
        key: 'q5Info',
        label: '۵. رضایت از اطلاع‌رسانی نمایندگی (تماس‌ها، پیامک‌ها و توضیحات)',
        shortLabel: 'اطلاع‌رسانی',
        journalLabel: 'اطلاع‌رسانی نمایندگی (تماس‌ها و پیامک‌ها)',
    },
    {
        key: 'q6Facilities',
        label: '۶. رضایت از امکانات رفاهی نمایندگی (اتاق انتظار، نوشیدنی، پارکینگ)',
        shortLabel: 'امکانات رفاهی',
        journalLabel: 'امکانات رفاهی نمایندگی (اتاق انتظار، نوشیدنی، پارکینگ)',
    },
];

const SUBMITTED_STORAGE_KEY = 'autolead_submitted_surveys_v1';

export interface SubmittedSurveyRecord {
    tid: string;
    submittedAtIso: string;
    averageScore: number;
    csiPercentage: number;
    syncedToServer: boolean;
}

const toEnglishDigits = (str: string): string =>
    str
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export const normalizeIranMobile = (raw?: string | null): string => {
    if (!raw) return '';
    let digits = toEnglishDigits(String(raw)).replace(/[^\d]/g, '');
    if (digits.startsWith('0098')) digits = digits.slice(4);
    else if (digits.startsWith('98') && digits.length >= 12) digits = digits.slice(2);
    if (digits.length === 10 && digits.startsWith('9')) digits = '0' + digits;
    return digits;
};

export const isValidIranMobile = (raw?: string | null): boolean => {
    const normalized = normalizeIranMobile(raw);
    return /^09\d{9}$/.test(normalized);
};

export const maskPhoneForDisplay = (raw?: string | null): string => {
    const normalized = normalizeIranMobile(raw);
    if (normalized.length !== 11) return '';
    return `${normalized.slice(0, 4)}***${normalized.slice(7)}`;
};

const SHORT_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/**
 * Generates a short, human-friendly, unambiguous random code (no 0/o/1/l/i confusion).
 */
export const generateShortSurveyCode = (length = 5): string => {
    let out = '';
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const arr = new Uint8Array(length);
        crypto.getRandomValues(arr);
        for (let i = 0; i < length; i++) {
            out += SHORT_ALPHABET[arr[i] % SHORT_ALPHABET.length];
        }
        return out;
    }
    for (let i = 0; i < length; i++) {
        out += SHORT_ALPHABET[Math.floor(Math.random() * SHORT_ALPHABET.length)];
    }
    return out;
};

export const generateSurveyTokenId = (): string => generateShortSurveyCode(5);

export const encodeShortSurveyCode = (options: {
    userId?: number;
    code: string;
    carModel?: string;
}): string => {
    const uidPart =
        options.userId && Number.isFinite(options.userId) && options.userId > 0
            ? Math.round(options.userId).toString(36)
            : '0';
    const cleanCode = options.code.trim().toLowerCase().replace(/[^a-z0-9]/g, '') || generateShortSurveyCode(5);
    const matchedKm = options.carModel?.trim()
        ? findKermanMotorProduct({ name: options.carModel.trim(), brand: '' })
        : null;
    if (matchedKm?.slug) {
        return `${uidPart}.${cleanCode}.${matchedKm.slug.toLowerCase()}`;
    }
    return `${uidPart}.${cleanCode}`;
};

export const decodeShortSurveyCode = (raw?: string | null): SurveyTokenPayload | null => {
    if (!raw || typeof raw !== 'string') return null;
    const cleaned = raw.trim().toLowerCase();
    const parts = cleaned.split('.');
    if (parts.length < 2 || parts.length > 3) return null;

    const [uidPart, codePart, carSlug] = parts;
    if (!/^[a-z0-9]+$/.test(uidPart)) return null;
    if (!/^[a-z0-9]{4,12}$/.test(codePart)) return null;

    const uidNum = uidPart === '0' ? undefined : parseInt(uidPart, 36);
    if (uidPart !== '0' && (!Number.isFinite(uidNum) || (uidNum as number) <= 0)) {
        return null;
    }

    let carName: string | undefined;
    if (carSlug) {
        const km = KERMAN_MOTOR_PRODUCTS.find((p) => p.slug.toLowerCase() === carSlug);
        carName = km ? `${km.brand} ${km.name}` : undefined;
    }

    return {
        tid: codePart,
        t: 'delivery',
        uid: uidNum,
        car: carName,
        ts: Date.now(),
    };
};

const utf8ToBase64Url = (input: string): string => {
    const bytes = new TextEncoder().encode(input);
    let binary = '';
    bytes.forEach((b) => {
        binary += String.fromCharCode(b);
    });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const base64UrlToUtf8 = (input: string): string => {
    let base64 = input.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4 !== 0) {
        base64 += '=';
    }
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
};

export const encodeSurveyToken = (payload: SurveyTokenPayload): string => {
    // Keep token compact and strictly limited to safe non-secret survey metadata
    const compact: Record<string, string | number> = {
        tid: payload.tid,
        t: payload.t,
        ts: payload.ts,
    };
    if (payload.uid && Number.isFinite(payload.uid) && payload.uid > 0) {
        compact.uid = Math.round(payload.uid);
    }
    if (payload.ph) compact.ph = normalizeIranMobile(payload.ph) || payload.ph.trim();
    if (payload.nm) compact.nm = payload.nm.trim().slice(0, 80);
    if (payload.car) compact.car = payload.car.trim().slice(0, 80);
    if (payload.dn) compact.dn = payload.dn.trim().slice(0, 80);
    return utf8ToBase64Url(JSON.stringify(compact));
};

export const decodeSurveyToken = (token?: string | null): SurveyTokenPayload | null => {
    if (!token || typeof token !== 'string') return null;
    const trimmed = token.trim();

    // Try ultra-short format first: <uid36>.<code5>[.<carSlug>]
    const shortDecoded = decodeShortSurveyCode(trimmed);
    if (shortDecoded) return shortDecoded;

    // Fallback to legacy base64url JSON token format
    try {
        const json = base64UrlToUtf8(trimmed);
        const parsed = JSON.parse(json);
        if (!parsed || typeof parsed !== 'object') return null;
        if (typeof parsed.tid !== 'string' || parsed.tid.trim().length < 4) return null;
        if (parsed.t !== 'delivery') return null;
        return {
            tid: parsed.tid.trim(),
            t: 'delivery',
            uid: typeof parsed.uid === 'number' && parsed.uid > 0 ? parsed.uid : undefined,
            ph: typeof parsed.ph === 'string' && parsed.ph.trim() ? normalizeIranMobile(parsed.ph) || parsed.ph.trim() : undefined,
            nm: typeof parsed.nm === 'string' && parsed.nm.trim() ? parsed.nm.trim() : undefined,
            car: typeof parsed.car === 'string' && parsed.car.trim() ? parsed.car.trim() : undefined,
            dn: typeof parsed.dn === 'string' && parsed.dn.trim() ? parsed.dn.trim() : undefined,
            ts: typeof parsed.ts === 'number' && Number.isFinite(parsed.ts) ? parsed.ts : Date.now(),
        };
    } catch {
        return null;
    }
};

export const getOriginSafe = (): string => {
    if (typeof window !== 'undefined' && window.location?.origin) {
        return window.location.origin;
    }
    return '';
};

export const buildSurveyUrlForCustomer = (options: {
    customer?: Pick<User, 'id' | 'FullName' | 'Number' | 'CarModel'> | null;
    carModel?: string;
    dealershipName?: string;
    tokenId?: string;
}): { token: string; tokenId: string; url: string; payload: SurveyTokenPayload } => {
    const tokenId = options.tokenId || generateShortSurveyCode(5);
    const uid = options.customer?.id ? Number(options.customer.id) : undefined;
    const carModel = (options.carModel || options.customer?.CarModel || '').trim() || undefined;
    const shortCode = encodeShortSurveyCode({
        userId: uid,
        code: tokenId,
        carModel,
    });
    const payload: SurveyTokenPayload = {
        tid: tokenId,
        t: 'delivery',
        uid,
        car: carModel,
        dn: options.dealershipName?.trim() || undefined,
        ts: Date.now(),
    };
    const origin = getOriginSafe();
    const url = `${origin}/?s=${shortCode}`;
    return { token: shortCode, tokenId, url, payload };
};

export const getCatalogShareKey = (car: Pick<Car, 'id' | 'name' | 'brand'>): string => {
    const kmProduct = findKermanMotorProduct(car);
    if (kmProduct?.slug) return kmProduct.slug;
    if (car.id && Number(car.id) > 0) return String(car.id);
    return car.name.trim();
};

export const buildCatalogShareUrl = (car: Pick<Car, 'id' | 'name' | 'brand'>): string => {
    const origin = getOriginSafe();
    const key = getCatalogShareKey(car);
    return `${origin}/?catalog=${encodeURIComponent(key)}`;
};

export const calculateSurveyStats = (scores: DeliverySurveyScores): { averageScore: number; csiPercentage: number } => {
    const values = DELIVERY_SURVEY_DIMENSIONS.map((d) => scores[d.key]);
    const valid = values.filter((v) => Number.isFinite(v) && v >= 1 && v <= 10);
    if (valid.length === 0) return { averageScore: 0, csiPercentage: 0 };
    const avg = Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(1));
    return {
        averageScore: avg,
        csiPercentage: Math.round((avg / 10) * 100),
    };
};

export const formatDeliverySurveyJournalText = (params: {
    tokenId: string;
    scores: DeliverySurveyScores;
    comment?: string;
    carModel?: string;
    customerName?: string;
}): string => {
    const { averageScore, csiPercentage } = calculateSurveyStats(params.scores);
    const lines: string[] = [
        '🚗 نظرسنجی تحویل خودرو (لینک اختصاصی آنلاین)',
    ];
    if (params.customerName?.trim()) {
        lines.push(`نام مشتری: ${params.customerName.trim()}`);
    }
    if (params.carModel?.trim()) {
        lines.push(`خودرو: ${params.carModel.trim()}`);
    }
    DELIVERY_SURVEY_DIMENSIONS.forEach((dim, idx) => {
        const val = params.scores[dim.key];
        lines.push(`${idx + 1}. ${dim.journalLabel}: [${val} از 10]`);
    });
    lines.push(`میانگین امتیاز: ${averageScore} از 10 (شاخص CSI: ${csiPercentage}%)`);
    if (params.comment?.trim()) {
        lines.push(`توضیحات تکمیلی مشتری: ${params.comment.trim()}`);
    }
    lines.push(`[SURVEY_TOKEN:${params.tokenId}]`);
    return lines.join('\n');
};

const readSubmittedMap = (): Record<string, SubmittedSurveyRecord> => {
    try {
        const raw = localStorage.getItem(SUBMITTED_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};

export const getSubmittedSurveyRecord = (tokenId?: string | null): SubmittedSurveyRecord | null => {
    if (!tokenId) return null;
    const map = readSubmittedMap();
    return map[tokenId] || null;
};

export const markSurveyTokenSubmitted = (record: SubmittedSurveyRecord): void => {
    try {
        const map = readSubmittedMap();
        map[record.tid] = record;
        localStorage.setItem(SUBMITTED_STORAGE_KEY, JSON.stringify(map));
        syncSingleItemToMysql('crm_survey_submissions', record);
    } catch {
        // Ignore storage quota errors
    }
};

export const shareOrCopyText = async (params: {
    title: string;
    text: string;
    url?: string;
}): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
            await navigator.share({
                title: params.title,
                text: params.text,
                url: params.url,
            });
            return 'shared';
        } catch (err: any) {
            if (err?.name === 'AbortError') return 'cancelled';
            // Fall through to clipboard copy
        }
    }

    const fullText = params.url && !params.text.includes(params.url)
        ? `${params.text}\n${params.url}`
        : params.text;

    try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(fullText);
            return 'copied';
        }
    } catch {
        // Fallback below
    }

    try {
        const textarea = document.createElement('textarea');
        textarea.value = fullText;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        return ok ? 'copied' : 'failed';
    } catch {
        return 'failed';
    }
};

export const copyPlainText = async (text: string): Promise<boolean> => {
    try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // Fallback below
    }
    try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        return ok;
    } catch {
        return false;
    }
};

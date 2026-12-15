import type { CustomerJournal, User } from '../types';
import {
    DateRangeMs,
    isTimestampInDateRange,
    normalizePhone10,
    parseFlexibleDateMs,
    toEnglishDigits,
} from './customerCallAnalytics';

export type SurveyFilterMode =
    | 'all'
    | 'has_survey'
    | 'no_survey'
    | 'reg_survey'
    | 'delivery_survey';

export type SurveyCategory = 'delivery' | 'registration' | 'custom' | 'other';

export interface ParsedDeliverySurveyEntry {
    journalId: number | string;
    userId?: number;
    phone10: string;
    author: string;
    createdAt: string;
    timestampMs: number | null;
    q1Speed: number;
    q2Process: number;
    q3Staff: number;
    q4Quality: number;
    q5Info: number;
    q6Facilities: number;
    rawScores: (number | null)[];
    answeredCount: number;
    hasNumericScores: boolean;
    averageScore: number;
    csiPercentage: number;
    satisfactionBucket: 'excellent' | 'good' | 'medium' | 'weak';
    comment: string;
    rawContent: string;
}

export interface ParsedCustomSurveyEntry {
    journalId: number | string;
    userId?: number;
    phone10: string;
    author: string;
    createdAt: string;
    timestampMs: number | null;
    templateTitle: string;
    answers: Array<{
        question: string;
        answer: string;
        numericScore: number | null;
    }>;
    averageScore: number | null;
    csiPercentage: number | null;
    comment: string;
    rawContent: string;
}

export interface ParsedRegistrationSurveyEntry {
    journalId: number | string;
    userId?: number;
    phone10: string;
    author: string;
    createdAt: string;
    timestampMs: number | null;
    regType: 'internet' | 'presence' | 'unknown';
    regTypeDetail: string;
    acquisitionChannel: string;
    receivedConsultation: 'yes' | 'no' | 'unknown';
    documentStaffName: string;
    satisfiedWithStaff: 'yes' | 'no' | 'unknown';
    comment: string;
    rawContent: string;
}

export interface CustomerSurveyRecord {
    journalId: number | string;
    category: SurveyCategory;
    author: string;
    createdAt: string;
    timestampMs: number | null;
    rawContent: string;
    delivery?: ParsedDeliverySurveyEntry;
    registration?: ParsedRegistrationSurveyEntry;
    custom?: ParsedCustomSurveyEntry;
}

export interface CustomerSurveyProfile {
    userId: number;
    hasSurvey: boolean;
    hasDeliverySurvey: boolean;
    hasRegistrationSurvey: boolean;
    hasCustomSurvey: boolean;
    totalSurveys: number;
    deliveryCount: number;
    registrationCount: number;
    customCount: number;
    latestSurveyAt: string;
    latestDeliveryCsi?: number;
    latestDeliveryAvgScore?: number;
    latestRegSatisfied?: 'yes' | 'no' | 'unknown';
    latestCustomAvgScore?: number | null;
    records: CustomerSurveyRecord[];
}

export interface CustomerSurveyIndex {
    byUserId: Record<number, CustomerSurveyProfile>;
    counts: {
        totalUsers: number;
        withSurvey: number;
        withoutSurvey: number;
        withDeliverySurvey: number;
        withRegistrationSurvey: number;
    };
}

export interface DeliveryDimensionSummary {
    id: 'q1' | 'q2' | 'q3' | 'q4' | 'q5' | 'q6';
    title: string;
    shortTitle: string;
    avgScore: number;
    percent: number;
    answeredCount: number;
}

export interface ChannelBreakdownItem {
    channel: string;
    count: number;
    percent: number;
    satisfiedCount: number;
    satisfiedPercent: number;
}

export interface StaffSurveyBreakdownItem {
    staffName: string;
    totalHandled: number;
    satisfiedCount: number;
    unsatisfiedCount: number;
    satisfactionRate: number;
}

export interface CarModelSurveySummary {
    carModel: string;
    surveyedCustomers: number;
    totalSurveys: number;
    deliveryCount: number;
    registrationCount: number;
    avgDeliveryScore: number | null;
    deliveryCsiPercent: number | null;
    regSatisfactionPercent: number | null;
}

export interface SurveyedCustomerReportRow {
    user: User;
    profile: CustomerSurveyProfile;
    latestRecord: CustomerSurveyRecord;
    latestAuthor: string;
    latestDate: string;
    latestComment: string;
    deliveryAvgScore: number | null;
    deliveryCsiPercent: number | null;
    regSatisfied: 'yes' | 'no' | 'unknown' | null;
    customAvgScore: number | null;
    needsAttention: boolean;
}

export interface ComprehensiveSurveyReport {
    periodLabel: string;
    totalCustomersInScope: number;
    surveyedCustomersCount: number;
    unsurveyedCustomersCount: number;
    coveragePercent: number;
    totalSurveysCount: number;
    deliverySurveysCount: number;
    registrationSurveysCount: number;
    customSurveysCount: number;
    customAvgScore: number | null;
    otherSurveysCount: number;
    deliverySummary: {
        count: number;
        overallAvgScore: number;
        overallCsiPercent: number;
        satisfactionLevel: string;
        dimensions: DeliveryDimensionSummary[];
        bestDimension: DeliveryDimensionSummary | null;
        weakestDimension: DeliveryDimensionSummary | null;
        distribution: {
            excellentCount: number; // >= 9
            goodCount: number; // >= 7 && < 9
            mediumCount: number; // >= 5 && < 7
            weakCount: number; // < 5
        };
    } | null;
    registrationSummary: {
        count: number;
        internetCount: number;
        presenceCount: number;
        consultationYesCount: number;
        consultationNoCount: number;
        satisfiedCount: number;
        unsatisfiedCount: number;
        satisfactionRatePercent: number;
        channels: ChannelBreakdownItem[];
        staffBreakdown: StaffSurveyBreakdownItem[];
    } | null;
    carModelBreakdown: CarModelSurveySummary[];
    customerRows: SurveyedCustomerReportRow[];
    attentionCount: number;
}

export const isSurveyJournalContent = (content?: string | null): boolean => {
    if (!content) return false;
    const text = String(content);
    const lower = text.toLowerCase();
    return (
        text.includes('📝 گزارش نظرسنجی ثبت‌نام / خرید') ||
        text.includes('🚗 نظرسنجی تحویل خودرو') ||
        text.includes('نظرسنجی') ||
        text.includes('رضایت‌سنجی') ||
        text.includes('رضایت سنجی') ||
        lower.includes('survey') ||
        lower.includes('csi') ||
        (text.includes('امتیاز') &&
            (text.includes('تحویل') ||
                text.includes('نمایندگی') ||
                text.includes('پرسنل') ||
                text.includes('ثبت‌نام') ||
                text.includes('خرید')))
    );
};

export const classifySurveyJournalCategory = (content?: string | null): SurveyCategory => {
    const text = String(content || '');
    if (
        text.includes('🚗 نظرسنجی تحویل خودرو') ||
        text.includes('سرعت خدمات نمایندگی') ||
        text.includes('فرایند تحویل خودرو')
    ) {
        return 'delivery';
    }
    if (
        text.includes('📝 گزارش نظرسنجی ثبت‌نام / خرید') ||
        text.includes('نوع ثبت‌نام:') ||
        text.includes('نحوه آشنایی با ما:')
    ) {
        return 'registration';
    }
    if (text.includes('📋 گزارش نظرسنجی')) {
        return 'custom';
    }
    return 'other';
};

export const parseDeliverySurveyJournal = (
    journal: CustomerJournal
): ParsedDeliverySurveyEntry | null => {
    const content = String(journal?.content || '');
    if (classifySurveyJournalCategory(content) !== 'delivery') return null;

    const normalizedContent = toEnglishDigits(content);
    const lines = normalizedContent.split('\n');
    let q1: number | null = null;
    let q2: number | null = null;
    let q3: number | null = null;
    let q4: number | null = null;
    let q5: number | null = null;
    let q6: number | null = null;
    let comment = '';

    const extractScore = (str: string): number | null => {
        const match =
            str.match(/\[(\d+)\s*(?:از|\/)\s*10\]/) ||
            str.match(/(\d+)\s*(?:از|\/)\s*10/);
        if (!match) return null;
        const val = parseInt(match[1], 10);
        return Number.isFinite(val) && val >= 0 && val <= 10 ? val : null;
    };

    lines.forEach((rawLine) => {
        const l = rawLine.trim();
        if (!l) return;
        if (l.includes('سرعت')) {
            q1 = extractScore(l);
        } else if (
            l.includes('فرایند') ||
            l.includes('تحویل خودرو') ||
            l.includes('مدارک') ||
            l.includes('توضیحات هنگام')
        ) {
            if (!l.startsWith('🚗')) {
                q2 = extractScore(l);
            }
        } else if (l.includes('برخورد') || l.includes('پاسخگویی') || l.includes('پرسنل')) {
            q3 = extractScore(l);
        } else if (l.includes('سلامت') || l.includes('کیفیت')) {
            q4 = extractScore(l);
        } else if (l.includes('اطلاع') || l.includes('پیامک') || l.includes('تماس')) {
            q5 = extractScore(l);
        } else if (
            l.includes('امکانات') ||
            l.includes('رفاهی') ||
            l.includes('انتظار') ||
            l.includes('پارکینگ')
        ) {
            q6 = extractScore(l);
        } else if (l.includes('توضیحات تکمیلی') || l.includes('توضیحات:')) {
            comment = l
                .replace(/توضیحات تکمیلی مشتری:|توضیحات تکمیلی:|توضیحات:/g, '')
                .trim();
        }
    });

    if (q1 === null && q2 === null && q3 === null && q4 === null && q5 === null && q6 === null) {
        const allMatches = [...normalizedContent.matchAll(/\[(\d+)\s*(?:از|\/)\s*10\]/g)]
            .map((m) => parseInt(m[1], 10))
            .filter((n) => Number.isFinite(n) && n >= 0 && n <= 10);
        if (allMatches.length >= 6) {
            [q1, q2, q3, q4, q5, q6] = allMatches;
        }
    }

    const rawScores: (number | null)[] = [q1, q2, q3, q4, q5, q6];
    const validScores = rawScores.filter((s): s is number => s !== null && s >= 0 && s <= 10);
    const hasNumericScores = validScores.length > 0;
    const averageScore =
        hasNumericScores
            ? Number((validScores.reduce((a, b) => a + b, 0) / validScores.length).toFixed(1))
            : 0;
    const csiPercentage = Math.round((averageScore / 10) * 100);

    let satisfactionBucket: 'excellent' | 'good' | 'medium' | 'weak' = 'excellent';
    if (averageScore < 5) satisfactionBucket = 'weak';
    else if (averageScore < 7) satisfactionBucket = 'medium';
    else if (averageScore < 9) satisfactionBucket = 'good';

    const rawId = journal.userId ?? journal.customerId ?? journal.customer_id;
    const userIdNum = rawId !== undefined && rawId !== null ? Number(rawId) : undefined;
    const phone10 = normalizePhone10(journal.customerNumber || journal.number);

    return {
        journalId: journal.id ?? `${userIdNum || phone10}_${journal.createdAt}`,
        userId: userIdNum && Number.isFinite(userIdNum) ? userIdNum : undefined,
        phone10,
        author: (journal.author || 'کاربر سیستم').trim(),
        createdAt: journal.createdAt || '',
        timestampMs: parseFlexibleDateMs(journal.createdAt),
        q1Speed: q1 ?? 0,
        q2Process: q2 ?? 0,
        q3Staff: q3 ?? 0,
        q4Quality: q4 ?? 0,
        q5Info: q5 ?? 0,
        q6Facilities: q6 ?? 0,
        rawScores,
        answeredCount: validScores.length,
        hasNumericScores,
        averageScore,
        csiPercentage,
        satisfactionBucket,
        comment,
        rawContent: String(journal.content || ''),
    };
};

export const parseCustomSurveyJournal = (
    journal: CustomerJournal
): ParsedCustomSurveyEntry | null => {
    const content = String(journal?.content || '');
    if (classifySurveyJournalCategory(content) !== 'custom') return null;

    const normalized = toEnglishDigits(content);
    const lines = normalized.split('\n');
    let templateTitle = 'پرسشنامه سفارشی';
    let comment = '';
    const answers: Array<{ question: string; answer: string; numericScore: number | null }> = [];
    const numericScores: number[] = [];

    lines.forEach((rawLine, idx) => {
        const l = rawLine.trim();
        if (!l) return;
        if (idx === 0 && l.includes('📋 گزارش نظرسنجی')) {
            const titlePart = l.replace(/📋 گزارش نظرسنجی(?:\s*سفارشی)?\s*[:：]?/, '').trim();
            if (titlePart) templateTitle = titlePart;
            return;
        }
        if (l.startsWith('📊') || l.startsWith('⭐️')) return;
        if (l.includes('توضیحات تکمیلی') || l.startsWith('توضیحات:')) {
            comment = l
                .replace(/💬\s*/g, '')
                .replace(/توضیحات تکمیلی مشتری:|توضیحات تکمیلی:|توضیحات:/g, '')
                .trim();
            return;
        }
        if (l.startsWith('-') || l.startsWith('•')) {
            const clean = l.replace(/^[-•]\s*/, '').trim();
            const scoreMatch = clean.match(/\[(\d+)\s*(?:از|\/)\s*10\]/) || clean.match(/(\d+)\s*(?:از|\/)\s*10/);
            const colonIdx = clean.indexOf(':');
            const question = colonIdx >= 0 ? clean.slice(0, colonIdx).trim() : clean;
            const answer = colonIdx >= 0 ? clean.slice(colonIdx + 1).trim() : '';
            let numericScore: number | null = null;
            if (scoreMatch) {
                const val = parseInt(scoreMatch[1], 10);
                if (Number.isFinite(val) && val >= 0 && val <= 10) {
                    numericScore = val;
                    numericScores.push(val);
                }
            }
            answers.push({ question, answer, numericScore });
        }
    });

    const averageScore =
        numericScores.length > 0
            ? Number((numericScores.reduce((a, b) => a + b, 0) / numericScores.length).toFixed(1))
            : null;
    const csiPercentage = averageScore !== null ? Math.round((averageScore / 10) * 100) : null;

    const rawId = journal.userId ?? journal.customerId ?? journal.customer_id;
    const userIdNum = rawId !== undefined && rawId !== null ? Number(rawId) : undefined;
    const phone10 = normalizePhone10(journal.customerNumber || journal.number);

    return {
        journalId: journal.id ?? `${userIdNum || phone10}_${journal.createdAt}`,
        userId: userIdNum && Number.isFinite(userIdNum) ? userIdNum : undefined,
        phone10,
        author: (journal.author || 'کاربر سیستم').trim(),
        createdAt: journal.createdAt || '',
        timestampMs: parseFlexibleDateMs(journal.createdAt),
        templateTitle,
        answers,
        averageScore,
        csiPercentage,
        comment,
        rawContent: content,
    };
};

export const parseRegistrationSurveyJournal = (
    journal: CustomerJournal
): ParsedRegistrationSurveyEntry | null => {
    const content = String(journal?.content || '');
    if (classifySurveyJournalCategory(content) !== 'registration') return null;

    const lines = toEnglishDigits(content).split('\n');
    let regType: 'internet' | 'presence' | 'unknown' = 'unknown';
    let regTypeDetail = '';
    let acquisitionChannel = '';
    let receivedConsultation: 'yes' | 'no' | 'unknown' = 'unknown';
    let documentStaffName = '';
    let satisfiedWithStaff: 'yes' | 'no' | 'unknown' = 'unknown';
    let comment = '';

    lines.forEach((rawLine) => {
        const l = rawLine.trim();
        if (!l) return;

        if (l.includes('نوع ثبت‌نام') || l.includes('نوع ثبت نام')) {
            if (l.includes('اینترنتی')) regType = 'internet';
            else if (l.includes('حضوری')) regType = 'presence';
            const detailMatch = l.match(/\(([^)]+)\)/);
            if (detailMatch && detailMatch[1] && !detailMatch[1].includes('بدون جزئیات')) {
                regTypeDetail = detailMatch[1].trim();
            }
        } else if (l.includes('نحوه آشنایی')) {
            const idx = l.indexOf(':');
            if (idx !== -1) {
                acquisitionChannel = l.slice(idx + 1).trim();
            }
        } else if (l.includes('مشاوره')) {
            if (l.includes('بله')) receivedConsultation = 'yes';
            else if (l.includes('خیر')) receivedConsultation = 'no';
        } else if (l.includes('تکمیل مدارک')) {
            const idx = l.indexOf(':');
            if (idx !== -1) {
                documentStaffName = l.slice(idx + 1).trim();
            }
        } else if (l.includes('رضایت از برخورد') || l.includes('مراحل ثبت')) {
            if (l.includes('بله')) satisfiedWithStaff = 'yes';
            else if (l.includes('خیر')) satisfiedWithStaff = 'no';
        } else if (l.includes('توضیحات تکمیلی') || l.includes('توضیحات:')) {
            comment = l
                .replace(/توضیحات تکمیلی مشتری:|توضیحات تکمیلی:|توضیحات:/g, '')
                .trim();
        }
    });

    const rawId = journal.userId ?? journal.customerId ?? journal.customer_id;
    const userIdNum = rawId !== undefined && rawId !== null ? Number(rawId) : undefined;
    const phone10 = normalizePhone10(journal.customerNumber || journal.number);

    return {
        journalId: journal.id ?? `${userIdNum || phone10}_${journal.createdAt}`,
        userId: userIdNum && Number.isFinite(userIdNum) ? userIdNum : undefined,
        phone10,
        author: (journal.author || 'کاربر سیستم').trim(),
        createdAt: journal.createdAt || '',
        timestampMs: parseFlexibleDateMs(journal.createdAt),
        regType,
        regTypeDetail,
        acquisitionChannel,
        receivedConsultation,
        documentStaffName,
        satisfiedWithStaff,
        comment,
        rawContent: content,
    };
};

const toSurveyRecord = (journal: CustomerJournal): CustomerSurveyRecord | null => {
    if (!journal || !isSurveyJournalContent(journal.content)) return null;
    const category = classifySurveyJournalCategory(journal.content);
    const createdAt = journal.createdAt || '';
    const timestampMs = parseFlexibleDateMs(createdAt);
    const author = (journal.author || 'کاربر سیستم').trim();
    const rawContent = String(journal.content || '');
    const fallbackId = `${journal.userId ?? journal.customerId ?? ''}_${createdAt}_${rawContent.slice(0, 24)}`;

    if (category === 'delivery') {
        const delivery = parseDeliverySurveyJournal(journal) || undefined;
        return {
            journalId: journal.id ?? fallbackId,
            category,
            author,
            createdAt,
            timestampMs,
            rawContent,
            delivery,
        };
    }

    if (category === 'registration') {
        const registration = parseRegistrationSurveyJournal(journal) || undefined;
        return {
            journalId: journal.id ?? fallbackId,
            category,
            author,
            createdAt,
            timestampMs,
            rawContent,
            registration,
        };
    }

    if (category === 'custom') {
        const custom = parseCustomSurveyJournal(journal) || undefined;
        return {
            journalId: journal.id ?? fallbackId,
            category,
            author,
            createdAt,
            timestampMs,
            rawContent,
            custom,
        };
    }

    return {
        journalId: journal.id ?? fallbackId,
        category: 'other',
        author,
        createdAt,
        timestampMs,
        rawContent,
    };
};

const getJournalKeys = (journal: CustomerJournal): { userId: number | null; phone10: string } => {
    const rawId = journal.userId ?? journal.customerId ?? journal.customer_id;
    const parsedId = rawId !== undefined && rawId !== null && String(rawId).trim() !== '' ? Number(rawId) : NaN;
    const userId = Number.isFinite(parsedId) && parsedId > 0 ? parsedId : null;
    const phone10 = normalizePhone10(journal.customerNumber || journal.number);
    return { userId, phone10 };
};

export const buildCustomerSurveyIndex = (
    users: User[],
    journals: CustomerJournal[],
    dateRange?: DateRangeMs | null
): CustomerSurveyIndex => {
    const hasActiveDateRange = Boolean(
        dateRange && (dateRange.startMs !== null || dateRange.endMs !== null)
    );

    const recordsByUserId = new Map<number, CustomerSurveyRecord[]>();
    const recordsByPhone10 = new Map<string, CustomerSurveyRecord[]>();

    if (Array.isArray(journals)) {
        journals.forEach((j) => {
            if (!j || !isSurveyJournalContent(j.content)) return;
            if (hasActiveDateRange && !isTimestampInDateRange(j.createdAt, dateRange)) return;

            const record = toSurveyRecord(j);
            if (!record) return;

            const { userId, phone10 } = getJournalKeys(j);
            if (userId !== null) {
                const arr = recordsByUserId.get(userId);
                if (arr) arr.push(record);
                else recordsByUserId.set(userId, [record]);
            }
            if (phone10) {
                const arr = recordsByPhone10.get(phone10);
                if (arr) arr.push(record);
                else recordsByPhone10.set(phone10, [record]);
            }
        });
    }

    const byUserId: Record<number, CustomerSurveyProfile> = {};
    let withSurvey = 0;
    let withDeliverySurvey = 0;
    let withRegistrationSurvey = 0;

    users.forEach((user) => {
        const uid = Number(user.id);
        const p10 = normalizePhone10(user.Number);
        const mergedMap = new Map<string, CustomerSurveyRecord>();

        const addRecords = (list?: CustomerSurveyRecord[]) => {
            if (!list) return;
            list.forEach((rec) => {
                const dedupKey = `${rec.journalId}|${rec.category}|${rec.createdAt}|${rec.rawContent.slice(0, 40)}`;
                if (!mergedMap.has(dedupKey)) {
                    mergedMap.set(dedupKey, rec);
                }
            });
        };

        if (Number.isFinite(uid) && uid > 0) {
            addRecords(recordsByUserId.get(uid));
        }
        if (p10) {
            addRecords(recordsByPhone10.get(p10));
        }

        const records = Array.from(mergedMap.values()).sort((a, b) => {
            const ta = a.timestampMs ?? 0;
            const tb = b.timestampMs ?? 0;
            return tb - ta;
        });

        const deliveryRecords = records.filter((r) => r.category === 'delivery');
        const registrationRecords = records.filter((r) => r.category === 'registration');
        const customRecords = records.filter((r) => r.category === 'custom');

        const hasSurvey = records.length > 0;
        const hasDeliverySurvey = deliveryRecords.length > 0;
        const hasRegistrationSurvey = registrationRecords.length > 0;
        const hasCustomSurvey = customRecords.length > 0;

        if (hasSurvey) withSurvey += 1;
        if (hasDeliverySurvey) withDeliverySurvey += 1;
        if (hasRegistrationSurvey) withRegistrationSurvey += 1;

        const latestDelivery = deliveryRecords[0]?.delivery;
        const latestReg = registrationRecords[0]?.registration;
        const latestCustom = customRecords[0]?.custom;

        byUserId[uid] = {
            userId: uid,
            hasSurvey,
            hasDeliverySurvey,
            hasRegistrationSurvey,
            hasCustomSurvey,
            totalSurveys: records.length,
            deliveryCount: deliveryRecords.length,
            registrationCount: registrationRecords.length,
            customCount: customRecords.length,
            latestSurveyAt: records[0]?.createdAt || '',
            latestDeliveryCsi: latestDelivery ? latestDelivery.csiPercentage : undefined,
            latestDeliveryAvgScore: latestDelivery ? latestDelivery.averageScore : undefined,
            latestRegSatisfied: latestReg ? latestReg.satisfiedWithStaff : undefined,
            latestCustomAvgScore: latestCustom ? latestCustom.averageScore : undefined,
            records,
        };
    });

    return {
        byUserId,
        counts: {
            totalUsers: users.length,
            withSurvey,
            withoutSurvey: Math.max(0, users.length - withSurvey),
            withDeliverySurvey,
            withRegistrationSurvey,
        },
    };
};

export const analyzeComprehensiveSurveys = (
    users: User[],
    journals: CustomerJournal[],
    dateRange?: DateRangeMs | null
): ComprehensiveSurveyReport => {
    const hasActiveDateRange = Boolean(
        dateRange && (dateRange.startMs !== null || dateRange.endMs !== null)
    );
    const periodLabel = (hasActiveDateRange && dateRange?.label) || 'همه زمان‌ها';

    const index = buildCustomerSurveyIndex(users, journals, dateRange);

    const allDeliveryEntries: ParsedDeliverySurveyEntry[] = [];
    const allRegEntries: ParsedRegistrationSurveyEntry[] = [];
    const allCustomEntries: ParsedCustomSurveyEntry[] = [];
    let otherSurveysCount = 0;

    const carModelMap = new Map<
        string,
        {
            surveyedUserIds: Set<number>;
            totalSurveys: number;
            deliveryScores: number[];
            regSatisfied: number;
            regTotalWithDecision: number;
            registrationCount: number;
        }
    >();

    const customerRows: SurveyedCustomerReportRow[] = [];

    users.forEach((user) => {
        const profile = index.byUserId[Number(user.id)];
        if (!profile || !profile.hasSurvey) return;

        const modelKey = (user.CarModel || '').trim() || 'نامشخص';
        let modelAcc = carModelMap.get(modelKey);
        if (!modelAcc) {
            modelAcc = {
                surveyedUserIds: new Set<number>(),
                totalSurveys: 0,
                deliveryScores: [],
                regSatisfied: 0,
                regTotalWithDecision: 0,
                registrationCount: 0,
            };
            carModelMap.set(modelKey, modelAcc);
        }
        modelAcc.surveyedUserIds.add(Number(user.id));

        let customerDelAvgSum = 0;
        let customerDelCount = 0;
        let customerRegSatisfied: 'yes' | 'no' | 'unknown' | null = null;
        let customerCustomAvgSum = 0;
        let customerCustomCount = 0;
        let latestComment = '';

        profile.records.forEach((rec) => {
            modelAcc!.totalSurveys += 1;
            if (rec.category === 'delivery' && rec.delivery) {
                allDeliveryEntries.push(rec.delivery);
                if (rec.delivery.hasNumericScores) {
                    modelAcc!.deliveryScores.push(rec.delivery.averageScore);
                    customerDelAvgSum += rec.delivery.averageScore;
                    customerDelCount += 1;
                }
                if (!latestComment && rec.delivery.comment) {
                    latestComment = rec.delivery.comment;
                }
            } else if (rec.category === 'registration' && rec.registration) {
                allRegEntries.push(rec.registration);
                modelAcc!.registrationCount += 1;
                if (rec.registration.satisfiedWithStaff === 'yes') {
                    modelAcc!.regSatisfied += 1;
                    modelAcc!.regTotalWithDecision += 1;
                } else if (rec.registration.satisfiedWithStaff === 'no') {
                    modelAcc!.regTotalWithDecision += 1;
                }
                if (customerRegSatisfied === null) {
                    customerRegSatisfied = rec.registration.satisfiedWithStaff;
                }
                if (!latestComment && rec.registration.comment) {
                    latestComment = rec.registration.comment;
                }
            } else if (rec.category === 'custom' && rec.custom) {
                allCustomEntries.push(rec.custom);
                if (rec.custom.averageScore !== null) {
                    customerCustomAvgSum += rec.custom.averageScore;
                    customerCustomCount += 1;
                }
                if (!latestComment && rec.custom.comment) {
                    latestComment = rec.custom.comment;
                }
            } else {
                otherSurveysCount += 1;
            }
        });

        const deliveryAvgScore =
            customerDelCount > 0
                ? Number((customerDelAvgSum / customerDelCount).toFixed(1))
                : null;
        const deliveryCsiPercent =
            deliveryAvgScore !== null ? Math.round((deliveryAvgScore / 10) * 100) : null;
        const customAvgScore =
            customerCustomCount > 0
                ? Number((customerCustomAvgSum / customerCustomCount).toFixed(1))
                : null;

        const needsAttention =
            (deliveryAvgScore !== null && deliveryAvgScore < 6) ||
            (customAvgScore !== null && customAvgScore < 6) ||
            customerRegSatisfied === 'no';

        const latestRecord = profile.records[0];
        customerRows.push({
            user,
            profile,
            latestRecord,
            latestAuthor: latestRecord.author,
            latestDate: latestRecord.createdAt,
            latestComment,
            deliveryAvgScore,
            deliveryCsiPercent,
            regSatisfied: customerRegSatisfied,
            customAvgScore,
            needsAttention,
        });
    });

    // Delivery aggregate summary
    let deliverySummary: ComprehensiveSurveyReport['deliverySummary'] = null;
    if (allDeliveryEntries.length > 0) {
        const calcDim = (
            id: DeliveryDimensionSummary['id'],
            title: string,
            shortTitle: string,
            dimIdx: number
        ): DeliveryDimensionSummary => {
            const vals = allDeliveryEntries
                .map((e) => e.rawScores?.[dimIdx] ?? null)
                .filter((v): v is number => v !== null && v >= 0 && v <= 10);
            const avgScore =
                vals.length > 0
                    ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1))
                    : 0;
            return {
                id,
                title,
                shortTitle,
                avgScore,
                percent: Math.round((avgScore / 10) * 100),
                answeredCount: vals.length,
            };
        };

        const dimensions: DeliveryDimensionSummary[] = [
            calcDim('q1', '۱. سرعت خدمات نمایندگی', 'سرعت خدمات', 0),
            calcDim('q2', '۲. فرایند تحویل خودرو', 'فرایند تحویل', 1),
            calcDim('q3', '۳. برخورد و پاسخگویی پرسنل', 'برخورد پرسنل', 2),
            calcDim('q4', '۴. سلامت و کیفیت خودرو تحویل‌شده', 'سلامت خودرو', 3),
            calcDim('q5', '۵. اطلاع‌رسانی نمایندگی', 'اطلاع‌رسانی', 4),
            calcDim('q6', '۶. امکانات رفاهی نمایندگی', 'امکانات رفاهی', 5),
        ];

        const validDims = dimensions.filter((d) => d.answeredCount > 0);
        const overallAvgScore =
            validDims.length > 0
                ? Number(
                      (
                          validDims.reduce((sum, d) => sum + d.avgScore, 0) / validDims.length
                      ).toFixed(1)
                  )
                : 0;
        const overallCsiPercent = Math.round((overallAvgScore / 10) * 100);

        let satisfactionLevel = 'عالی و وفادار';
        if (overallAvgScore < 5) satisfactionLevel = 'ضعیف (نیازمند پیگیری فوری)';
        else if (overallAvgScore < 7) satisfactionLevel = 'متوسط (نیازمند بهبود)';
        else if (overallAvgScore < 8.5) satisfactionLevel = 'خوب و رضایت‌بخش';

        const sortedDims = [...validDims].sort((a, b) => b.avgScore - a.avgScore);

        let excellentCount = 0;
        let goodCount = 0;
        let mediumCount = 0;
        let weakCount = 0;
        allDeliveryEntries.forEach((e) => {
            if (!e.hasNumericScores) return;
            if (e.averageScore >= 9) excellentCount += 1;
            else if (e.averageScore >= 7) goodCount += 1;
            else if (e.averageScore >= 5) mediumCount += 1;
            else weakCount += 1;
        });

        deliverySummary = {
            count: allDeliveryEntries.length,
            overallAvgScore,
            overallCsiPercent,
            satisfactionLevel,
            dimensions,
            bestDimension: sortedDims[0] || null,
            weakestDimension: sortedDims[sortedDims.length - 1] || null,
            distribution: {
                excellentCount,
                goodCount,
                mediumCount,
                weakCount,
            },
        };
    }

    // Registration / Purchase aggregate summary
    let registrationSummary: ComprehensiveSurveyReport['registrationSummary'] = null;
    if (allRegEntries.length > 0) {
        let internetCount = 0;
        let presenceCount = 0;
        let consultationYesCount = 0;
        let consultationNoCount = 0;
        let satisfiedCount = 0;
        let unsatisfiedCount = 0;

        const channelMap = new Map<string, { count: number; satisfiedCount: number }>();
        const staffMap = new Map<string, { total: number; satisfied: number; unsatisfied: number }>();

        allRegEntries.forEach((e) => {
            if (e.regType === 'internet') internetCount += 1;
            else if (e.regType === 'presence') presenceCount += 1;

            if (e.receivedConsultation === 'yes') consultationYesCount += 1;
            else if (e.receivedConsultation === 'no') consultationNoCount += 1;

            if (e.satisfiedWithStaff === 'yes') satisfiedCount += 1;
            else if (e.satisfiedWithStaff === 'no') unsatisfiedCount += 1;

            const chName = (e.acquisitionChannel || '').trim() || 'ثبت‌نشده';
            const chEntry = channelMap.get(chName) || { count: 0, satisfiedCount: 0 };
            chEntry.count += 1;
            if (e.satisfiedWithStaff === 'yes') chEntry.satisfiedCount += 1;
            channelMap.set(chName, chEntry);

            const stName = (e.documentStaffName || '').trim() || 'ثبت‌نشده';
            const stEntry = staffMap.get(stName) || { total: 0, satisfied: 0, unsatisfied: 0 };
            stEntry.total += 1;
            if (e.satisfiedWithStaff === 'yes') stEntry.satisfied += 1;
            else if (e.satisfiedWithStaff === 'no') stEntry.unsatisfied += 1;
            staffMap.set(stName, stEntry);
        });

        const decisionTotal = satisfiedCount + unsatisfiedCount;
        const satisfactionRatePercent =
            decisionTotal > 0 ? Math.round((satisfiedCount / decisionTotal) * 100) : 0;

        const channels: ChannelBreakdownItem[] = Array.from(channelMap.entries())
            .map(([channel, val]) => ({
                channel,
                count: val.count,
                percent: Math.round((val.count / allRegEntries.length) * 100),
                satisfiedCount: val.satisfiedCount,
                satisfiedPercent:
                    val.count > 0 ? Math.round((val.satisfiedCount / val.count) * 100) : 0,
            }))
            .sort((a, b) => b.count - a.count);

        const staffBreakdown: StaffSurveyBreakdownItem[] = Array.from(staffMap.entries())
            .map(([staffName, val]) => {
                const decided = val.satisfied + val.unsatisfied;
                return {
                    staffName,
                    totalHandled: val.total,
                    satisfiedCount: val.satisfied,
                    unsatisfiedCount: val.unsatisfied,
                    satisfactionRate: decided > 0 ? Math.round((val.satisfied / decided) * 100) : 0,
                };
            })
            .sort((a, b) => b.totalHandled - a.totalHandled);

        registrationSummary = {
            count: allRegEntries.length,
            internetCount,
            presenceCount,
            consultationYesCount,
            consultationNoCount,
            satisfiedCount,
            unsatisfiedCount,
            satisfactionRatePercent,
            channels,
            staffBreakdown,
        };
    }

    const carModelBreakdown: CarModelSurveySummary[] = Array.from(carModelMap.entries())
        .map(([carModel, acc]) => {
            const avgDeliveryScore =
                acc.deliveryScores.length > 0
                    ? Number(
                          (
                              acc.deliveryScores.reduce((a, b) => a + b, 0) /
                              acc.deliveryScores.length
                          ).toFixed(1)
                      )
                    : null;
            return {
                carModel,
                surveyedCustomers: acc.surveyedUserIds.size,
                totalSurveys: acc.totalSurveys,
                deliveryCount: acc.deliveryScores.length,
                registrationCount: acc.registrationCount,
                avgDeliveryScore,
                deliveryCsiPercent:
                    avgDeliveryScore !== null ? Math.round((avgDeliveryScore / 10) * 100) : null,
                regSatisfactionPercent:
                    acc.regTotalWithDecision > 0
                        ? Math.round((acc.regSatisfied / acc.regTotalWithDecision) * 100)
                        : null,
            };
        })
        .sort((a, b) => b.totalSurveys - a.totalSurveys);

    customerRows.sort((a, b) => {
        const ta = a.latestRecord.timestampMs ?? 0;
        const tb = b.latestRecord.timestampMs ?? 0;
        return tb - ta;
    });

    const customNumericScores = allCustomEntries
        .map((e) => e.averageScore)
        .filter((s): s is number => s !== null && s >= 0 && s <= 10);
    const customAvgScore =
        customNumericScores.length > 0
            ? Number((customNumericScores.reduce((a, b) => a + b, 0) / customNumericScores.length).toFixed(1))
            : null;

    const totalSurveysCount =
        allDeliveryEntries.length + allRegEntries.length + allCustomEntries.length + otherSurveysCount;
    const coveragePercent =
        users.length > 0 ? Math.round((index.counts.withSurvey / users.length) * 100) : 0;

    return {
        periodLabel,
        totalCustomersInScope: users.length,
        surveyedCustomersCount: index.counts.withSurvey,
        unsurveyedCustomersCount: index.counts.withoutSurvey,
        coveragePercent,
        totalSurveysCount,
        deliverySurveysCount: allDeliveryEntries.length,
        registrationSurveysCount: allRegEntries.length,
        customSurveysCount: allCustomEntries.length,
        customAvgScore,
        otherSurveysCount,
        deliverySummary,
        registrationSummary,
        carModelBreakdown,
        customerRows,
        attentionCount: customerRows.filter((r) => r.needsAttention).length,
    };
};

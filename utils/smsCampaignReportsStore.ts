import * as XLSX from 'xlsx';
import { SmsCampaignRecipientReport, SmsCampaignReport } from '../types';
import { syncCollectionToMysql } from '../services/mysqlAppStoreClient';

export const SMS_CAMPAIGNS_UPDATED_EVENT = 'sms_campaigns_updated_event';
export const SMS_RECIPIENTS_UPDATED_EVENT = 'sms_recipients_updated_event';

const STORAGE_KEY = 'autolead_sms_campaign_reports_v1';
const RECIPIENTS_STORAGE_KEY = 'autolead_sms_recipient_reports_v1';

const INITIAL_SMS_CAMPAIGNS: SmsCampaignReport[] = [
    { id: 7210131, code: '7210131', title: 'حواله', messageText: 'از ایران خودرو جا موندی؟ فرصت حواله ایگل از دست نده 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۲۱ ۱۴:۰۸', sentTime: '۱۴۰۵/۰۹/۲۱ ۱۴:۰۹', requestedCount: 19698, sentCount: 19698, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7207622, code: '7207622', title: 'بیعانه', messageText: 'ساعت ۱۳ امروز با واریز بیعانه حواله ایگل رزرو کنید ۰۷۱۹۱۶۹۰۹۰۶ لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۱۹ ۰۹:۵۵', sentTime: '۱۴۰۵/۰۹/۱۹ ۰۹:۵۹', requestedCount: 3225, sentCount: 3225, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7204305, code: '7204305', title: 'حواله ایگل', messageText: 'ایگل حواله کارخانه نقدی سند بنام سرمایه گذاری حسینی 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۱۷ ۰۹:۲۷', sentTime: '۱۴۰۵/۰۹/۱۷ ۰۹:۳۰', requestedCount: 19619, sentCount: 19619, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7202469, code: '7202469', title: 'حواله ایگل', messageText: 'موجودی امروز اکس۵ تی۹ ایگل جی۴ کرمان موتور حسینی 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۱۶ ۱۰:۱۴', sentTime: '۱۴۰۵/۰۹/۱۶ ۱۰:۱۸', requestedCount: 3126, sentCount: 3126, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7198706, code: '7198706', title: 'حواله', messageText: 'فروش حواله ایگل با قیمت قبلی فقط امروز 07191690906 حسینی خودرو لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۱۴ ۱۰:۰۸', sentTime: '۱۴۰۵/۰۹/۱۴ ۱۰:۱۶', requestedCount: 19487, sentCount: 19487, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7193592, code: '7193592', title: 'ایگل نقد و اقساط', messageText: '۵۰۰ میلیون وام خرید فقط امروز J7 X5 ایگل J4 T9 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۱۰ ۱۰:۲۶', sentTime: '۱۴۰۵/۰۹/۱۰ ۱۰:۲۸', requestedCount: 19412, sentCount: 19412, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7191583, code: '7191583', title: 'حواله ایگل', messageText: 'حواله ایگل سند به نام شما از بازار جا نمانید ۰۷۱۹۱۶۹۰۹۰۶ لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۰۹ ۱۱:۰۱', sentTime: '۱۴۰۵/۰۹/۰۹ ۱۱:۰۲', requestedCount: 2860, sentCount: 2860, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7179776, code: '7179776', title: 'پیامک بلک فرایدی', messageText: 'کمسیون صفر ویژه بلک‌فرایدی حسینی خودرو ایگل، جی۴ 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۰۴ ۰۹:۲۳', sentTime: '۱۴۰۵/۰۹/۰۴ ۰۹:۲۵', requestedCount: 19339, sentCount: 19339, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7174936, code: '7174936', title: 'تبلیغ امروز', messageText: 'طلا ریخت؟ فرصت سرمایه گذاری و کسب سود حواله ایگل 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۰۲ ۰۹:۴۷', sentTime: '۱۴۰۵/۰۹/۰۲ ۰۹:۵۰', requestedCount: 19296, sentCount: 19296, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7173121, code: '7173121', title: 'حل شد یا داستانه هنوز', messageText: 'موجودی صفر و کارکرده ایگل جی۴ اکس۵ تی۸ تی۹ جی۷ 07191690906 لغو۱۱', partCount: 1, requestedTime: '۱۴۰۵/۰۹/۰۱ ۱۲:۱۶', sentTime: '۱۴۰۵/۰۹/۰۱ ۱۲:۲۰', requestedCount: 198, sentCount: 198, unsentCount: 0, notes: '', senderNumber: '2170002104' },
    { id: 7166729, code: '7166729', title: 'تماس ناموفق', messageText: 'با احترام در صورتی که موفق نشدید با همکاران ما مکالمه داشته باشید، ضمن پوزش خواهشمند است در صورت تمایل دوباره تماس بگیرید پاسخگوی شما هستیم. با تشکر حسینی خودرو شیراز 07191690906 لغو۱۱', partCount: 3, requestedTime: '۱۴۰۵/۰۸/۲۷ ۱۱:۰۲', sentTime: '۱۴۰۵/۰۸/۲۷ ۱۱:۰۴', requestedCount: 48, sentCount: 48, unsentCount: 0, notes: '', senderNumber: '2170002104' }
];

// --- Normalization Helpers ---

export const toEnglishDigitsSms = (str: string): string => {
    const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
    const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    let out = String(str ?? '');
    for (let i = 0; i < 10; i++) {
        out = out.replace(new RegExp(persianDigits[i], 'g'), String(i))
                 .replace(new RegExp(arabicDigits[i], 'g'), String(i));
    }
    return out;
};

export const normalizePersianHeader = (text: string): string => {
    return toEnglishDigitsSms(String(text ?? ''))
        .replace(/^\uFEFF/, '')
        .replace(/[\u200c\u200f]/g, ' ')
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
};

export const parseNumericCell = (val: unknown, fallback = 0): number => {
    const cleaned = toEnglishDigitsSms(String(val ?? '')).replace(/[,٬\s]/g, '').trim();
    if (!cleaned) return fallback;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : fallback;
};

export const normalizeIranPhone10 = (raw: unknown): string => {
    let digits = toEnglishDigitsSms(String(raw ?? '')).replace(/\D/g, '');
    if (digits.startsWith('0098')) digits = digits.slice(4);
    else if (digits.startsWith('98') && digits.length >= 12) digits = digits.slice(2);
    if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);
    if (digits.length > 10 && digits.endsWith(digits.slice(-10))) {
        return digits.slice(-10);
    }
    return digits;
};

export const formatIranPhone09 = (raw: unknown): string => {
    const p10 = normalizeIranPhone10(raw);
    if (p10.length === 10 && p10.startsWith('9')) {
        return `0${p10}`;
    }
    return toEnglishDigitsSms(String(raw ?? '')).trim();
};

// --- Universal CSV / Excel Reader ---

const parseCsvTextToRows = (csvText: string): string[][] => {
    const clean = csvText.replace(/^\uFEFF/, '');
    if (!clean.trim()) return [];

    // Detect delimiter from first non-empty line
    const firstLineEnd = clean.search(/\r?\n/);
    const firstLine = firstLineEnd >= 0 ? clean.slice(0, firstLineEnd) : clean;
    const commaCount = (firstLine.match(/,/g) || []).length;
    const semiCount = (firstLine.match(/;/g) || []).length;
    const tabCount = (firstLine.match(/\t/g) || []).length;
    let delimiter = ',';
    if (tabCount > commaCount && tabCount >= semiCount) delimiter = '\t';
    else if (semiCount > commaCount) delimiter = ';';

    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentVal = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        const next = clean[i + 1];

        if (inQuotes) {
            if (ch === '"' && next === '"') {
                currentVal += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                currentVal += ch;
            }
        } else {
            if (ch === '"') {
                inQuotes = true;
            } else if (ch === delimiter) {
                currentRow.push(currentVal.trim());
                currentVal = '';
            } else if (ch === '\r' && next === '\n') {
                currentRow.push(currentVal.trim());
                if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
                currentRow = [];
                currentVal = '';
                i++;
            } else if (ch === '\n' || ch === '\r') {
                currentRow.push(currentVal.trim());
                if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
                currentRow = [];
                currentVal = '';
            } else {
                currentVal += ch;
            }
        }
    }

    if (currentVal.length > 0 || currentRow.length > 0) {
        currentRow.push(currentVal.trim());
        if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
    }

    return rows;
};

const decodeTextBuffer = (buffer: ArrayBuffer): string => {
    const bytes = new Uint8Array(buffer);
    // Check UTF-16 LE BOM
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
        return new TextDecoder('utf-16le').decode(bytes);
    }
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        try {
            return new TextDecoder('windows-1256').decode(bytes);
        } catch {
            return new TextDecoder('utf-8').decode(bytes);
        }
    }
};

export const parseSpreadsheetFileToRows = async (file: File): Promise<string[][]> => {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const lowerName = file.name.toLowerCase();

    const isZipXlsx = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b; // PK
    const isOleXls =
        bytes.length >= 4 &&
        bytes[0] === 0xd0 &&
        bytes[1] === 0xcf &&
        bytes[2] === 0x11 &&
        bytes[3] === 0xe0;

    if (isZipXlsx || isOleXls || lowerName.endsWith('.xlsx')) {
        const workbook = XLSX.read(bytes, { type: 'array' });
        const sheetName = workbook.SheetNames[0];
        if (!sheetName) return [];
        const worksheet = workbook.Sheets[sheetName];
        const raw = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: '', raw: false });
        return raw
            .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []))
            .filter((r) => r.some((c) => c !== ''));
    }

    // Handle .xls that might actually be HTML table or CSV exported by Iranian SMS panels, as well as .csv/.txt
    const decoded = decodeTextBuffer(buffer);
    const trimmed = decoded.trim().toLowerCase();
    if (trimmed.startsWith('<html') || trimmed.startsWith('<!doctype') || trimmed.includes('<table')) {
        const workbook = XLSX.read(decoded, { type: 'string' });
        const sheetName = workbook.SheetNames[0];
        if (!sheetName) return [];
        const worksheet = workbook.Sheets[sheetName];
        const raw = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: '', raw: false });
        return raw
            .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []))
            .filter((r) => r.some((c) => c !== ''));
    }

    return parseCsvTextToRows(decoded);
};

export type SmsSpreadsheetKind = 'campaigns' | 'recipients' | 'unknown';

export const detectSmsSpreadsheetKind = (rows: string[][]): SmsSpreadsheetKind => {
    if (!rows || rows.length === 0) return 'unknown';
    const firstRow = rows[0].map(normalizePersianHeader);

    const hasRecipientMarkers = firstRow.some(
        (h) =>
            h.includes('شماره گیرنده') ||
            h.includes('وضعیت تحویل') ||
            h.includes('وضعیت دلیوری') ||
            h.includes('کد اوپراتور') ||
            h.includes('کد اپراتور') ||
            h.includes('recipient') ||
            h.includes('delivery status')
    );

    const hasCampaignMarkers = firstRow.some(
        (h) =>
            h.includes('عنوان ارسال') ||
            h.includes('متن پیامک') ||
            h.includes('تعداد درخواستی') ||
            h.includes('زمان ارسال درخواستی') ||
            h.includes('تعداد بخش') ||
            h.includes('فرستنده')
    );

    if (hasRecipientMarkers && !hasCampaignMarkers) return 'recipients';
    if (hasCampaignMarkers && !hasRecipientMarkers) return 'campaigns';
    return 'unknown';
};

// --- Campaigns Store ---

export const getSmsCampaignReports = (): SmsCampaignReport[] => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_SMS_CAMPAIGNS));
            return INITIAL_SMS_CAMPAIGNS;
        }
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : INITIAL_SMS_CAMPAIGNS;
    } catch {
        return INITIAL_SMS_CAMPAIGNS;
    }
};

export const saveSmsCampaignReports = (reports: SmsCampaignReport[]): void => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(reports));
        syncCollectionToMysql('sms_campaigns', reports);
        window.dispatchEvent(new Event(SMS_CAMPAIGNS_UPDATED_EVENT));
    } catch (e) {
        console.error('Failed to save SMS campaign reports', e);
    }
};

export const addSmsCampaignReport = (report: Omit<SmsCampaignReport, 'id'>): SmsCampaignReport => {
    const list = getSmsCampaignReports();
    const newId = Date.now();
    const newReport: SmsCampaignReport = {
        ...report,
        id: newId,
        code: toEnglishDigitsSms(report.code || String(newId)).trim(),
    };
    const updated = [newReport, ...list];
    saveSmsCampaignReports(updated);
    return newReport;
};

export const updateSmsCampaignReport = (id: number | string, updatedFields: Partial<SmsCampaignReport>): void => {
    const list = getSmsCampaignReports();
    const updated = list.map((item) => (item.id == id ? { ...item, ...updatedFields } : item));
    saveSmsCampaignReports(updated);
};

export const deleteSmsCampaignReport = (id: number | string): void => {
    const list = getSmsCampaignReports();
    const updated = list.filter((item) => item.id != id);
    saveSmsCampaignReports(updated);
};

const findHeaderIndex = (
    headers: string[],
    candidates: string[],
    fallbackIdx: number,
    allowFallback = true
): number => {
    const normalizedHeaders = headers.map(normalizePersianHeader);
    for (const candidate of candidates) {
        const normCand = normalizePersianHeader(candidate);
        const exactIdx = normalizedHeaders.findIndex((h) => h === normCand);
        if (exactIdx !== -1) return exactIdx;
    }
    for (const candidate of candidates) {
        const normCand = normalizePersianHeader(candidate);
        const partialIdx = normalizedHeaders.findIndex((h) => h.includes(normCand));
        if (partialIdx !== -1) return partialIdx;
    }
    if (!allowFallback) return -1;
    return fallbackIdx >= 0 && fallbackIdx < headers.length ? fallbackIdx : -1;
};

export const parseRowsToSmsCampaigns = (rows: string[][]): SmsCampaignReport[] => {
    if (rows.length === 0) return [];
    if (detectSmsSpreadsheetKind(rows) === 'recipients') return [];

    const firstRow = rows[0].map(normalizePersianHeader);
    const hasHeader = firstRow.some(
        (h) =>
            h.includes('کد ارسال') ||
            h.includes('عنوان') ||
            h.includes('متن پیامک') ||
            h.includes('ارسال شده') ||
            h.includes('code') ||
            h.includes('title')
    );

    const headers = hasHeader ? rows[0] : [];
    const dataRows = hasHeader ? rows.slice(1) : rows;

    const idxCode = hasHeader ? findHeaderIndex(headers, ['کد ارسال', 'کد کمپین', 'code'], 0, false) : 0;
    const idxTitle = hasHeader ? findHeaderIndex(headers, ['عنوان ارسال', 'عنوان کمپین', 'عنوان', 'title'], 1, false) : 1;
    const idxMsg = hasHeader ? findHeaderIndex(headers, ['متن پیامک', 'متن', 'message'], 2, false) : 2;
    const idxParts = hasHeader ? findHeaderIndex(headers, ['تعداد بخش', 'بخش', 'parts'], 3, false) : 3;
    const idxReqTime = hasHeader ? findHeaderIndex(headers, ['زمان ارسال درخواستی', 'زمان درخواستی'], 4, false) : 4;
    const idxSentTime = hasHeader ? findHeaderIndex(headers, ['زمان ارسال', 'تاریخ ارسال'], 5, false) : 5;
    const idxReqCount = hasHeader ? findHeaderIndex(headers, ['تعداد درخواستی', 'کل درخواستی'], 6, false) : 6;
    const idxSentCount = hasHeader ? findHeaderIndex(headers, ['ارسال شده', 'تعداد ارسال شده'], 7, false) : 7;
    const idxUnsentCount = hasHeader ? findHeaderIndex(headers, ['ارسال نشده', 'تعداد ارسال نشده'], 8, false) : 8;
    const idxNotes = hasHeader ? findHeaderIndex(headers, ['توضیحات', 'notes'], 9, false) : 9;
    const idxSender = hasHeader ? findHeaderIndex(headers, ['فرستنده', 'شماره فرستنده', 'sender'], 10, false) : 10;

    const results: SmsCampaignReport[] = [];
    dataRows.forEach((row, i) => {
        if (!row || row.length < 2) return;
        const getCell = (idx: number) => (idx >= 0 && idx < row.length ? row[idx] : '');
        const code = toEnglishDigitsSms(getCell(idxCode) || String(Date.now() + i)).trim();
        const title = getCell(idxTitle) || 'بدون عنوان';
        const messageText = getCell(idxMsg);
        const partCount = parseNumericCell(getCell(idxParts), 1) || 1;
        const requestedTime = getCell(idxReqTime);
        const sentTime = getCell(idxSentTime);
        const requestedCount = parseNumericCell(getCell(idxReqCount), 0);
        const sentCount = parseNumericCell(getCell(idxSentCount), 0);
        const unsentCount = parseNumericCell(getCell(idxUnsentCount), 0);
        const notes = getCell(idxNotes);
        const senderNumber = toEnglishDigitsSms(getCell(idxSender) || '2170002104').trim();

        results.push({
            id: code || `${Date.now()}_${i}`,
            code,
            title,
            messageText,
            partCount,
            requestedTime,
            sentTime,
            requestedCount,
            sentCount,
            unsentCount,
            notes,
            senderNumber,
        });
    });

    return results;
};

export const parseCsvToSmsCampaigns = (csvText: string): SmsCampaignReport[] => {
    return parseRowsToSmsCampaigns(parseCsvTextToRows(csvText));
};

export const parseSpreadsheetToSmsCampaigns = async (file: File): Promise<SmsCampaignReport[]> => {
    const rows = await parseSpreadsheetFileToRows(file);
    return parseRowsToSmsCampaigns(rows);
};

export const exportSmsCampaignsToCsv = (reports: SmsCampaignReport[]): void => {
    const headers = [
        'کد ارسال',
        'عنوان ارسال',
        'متن پیامک',
        'تعداد بخش',
        'زمان ارسال درخواستی',
        'زمان ارسال',
        'تعداد درخواستی',
        'ارسال شده',
        'ارسال نشده',
        'توضیحات',
        'فرستنده',
    ];
    const rows = reports.map((r) => [
        r.code,
        `"${(r.title || '').replace(/"/g, '""')}"`,
        `"${(r.messageText || '').replace(/"/g, '""')}"`,
        r.partCount,
        `"${r.requestedTime}"`,
        `"${r.sentTime}"`,
        r.requestedCount,
        r.sentCount,
        r.unsentCount,
        `"${(r.notes || '').replace(/"/g, '""')}"`,
        `"${r.senderNumber}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([new Uint8Array([0xef, 0xbb, 0xbf]), csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sms_campaign_reports_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
};

export const exportSmsCampaignsToExcel = (reports: SmsCampaignReport[]): void => {
    const data = reports.map((r) => ({
        'کد ارسال': r.code,
        'عنوان ارسال': r.title,
        'متن پیامک': r.messageText,
        'تعداد بخش': r.partCount,
        'زمان ارسال درخواستی': r.requestedTime,
        'زمان ارسال': r.sentTime,
        'تعداد درخواستی': r.requestedCount,
        'ارسال شده': r.sentCount,
        'ارسال نشده': r.unsentCount,
        'توضیحات': r.notes || '',
        'فرستنده': r.senderNumber,
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'کمپین‌های پیامکی');
    XLSX.writeFile(wb, `sms_campaign_reports_${new Date().toISOString().slice(0, 10)}.xlsx`);
};

// --- Recipient Delivery Reports Store & Integration ---

export const getSmsRecipientReports = (campaignCode?: string): SmsCampaignRecipientReport[] => {
    try {
        const raw = localStorage.getItem(RECIPIENTS_STORAGE_KEY);
        const list: SmsCampaignRecipientReport[] = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(list)) return [];
        if (!campaignCode) return list;
        const normCode = toEnglishDigitsSms(campaignCode).trim();
        return list.filter((item) => toEnglishDigitsSms(item.campaignCode).trim() === normCode);
    } catch {
        return [];
    }
};

export const saveSmsRecipientReports = (reports: SmsCampaignRecipientReport[]): void => {
    try {
        localStorage.setItem(RECIPIENTS_STORAGE_KEY, JSON.stringify(reports));
        syncCollectionToMysql('sms_recipients', reports);
        window.dispatchEvent(new Event(SMS_RECIPIENTS_UPDATED_EVENT));
    } catch (e) {
        console.error('Failed to save SMS recipient reports', e);
    }
};

export const addSmsRecipientReport = (
    report: Omit<SmsCampaignRecipientReport, 'id'>
): SmsCampaignRecipientReport => {
    const list = getSmsRecipientReports();
    const newItem: SmsCampaignRecipientReport = {
        ...report,
        id: `sms_rcp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        recipientNumber: formatIranPhone09(report.recipientNumber),
        campaignCode: toEnglishDigitsSms(report.campaignCode).trim(),
        trackingCode: String(report.trackingCode || '').trim(),
        createdAt: report.createdAt || new Date().toISOString(),
    };
    const updated = [newItem, ...list];
    saveSmsRecipientReports(updated);
    return newItem;
};

export const updateSmsRecipientReport = (
    id: string,
    updatedFields: Partial<SmsCampaignRecipientReport>
): void => {
    const list = getSmsRecipientReports();
    const updated = list.map((item) =>
        item.id === id
            ? {
                  ...item,
                  ...updatedFields,
                  recipientNumber:
                      updatedFields.recipientNumber !== undefined
                          ? formatIranPhone09(updatedFields.recipientNumber)
                          : item.recipientNumber,
                  campaignCode:
                      updatedFields.campaignCode !== undefined
                          ? toEnglishDigitsSms(updatedFields.campaignCode).trim()
                          : item.campaignCode,
              }
            : item
    );
    saveSmsRecipientReports(updated);
};

export const deleteSmsRecipientReport = (id: string): void => {
    const list = getSmsRecipientReports();
    const updated = list.filter((item) => item.id !== id);
    saveSmsRecipientReports(updated);
};

export const deleteSmsRecipientsByCampaign = (campaignCode: string): void => {
    const normCode = toEnglishDigitsSms(campaignCode).trim();
    const list = getSmsRecipientReports();
    const updated = list.filter((item) => toEnglishDigitsSms(item.campaignCode).trim() !== normCode);
    saveSmsRecipientReports(updated);
};

export const bulkUpsertSmsRecipientReports = (
    incoming: Array<Omit<SmsCampaignRecipientReport, 'id'>>
): { added: number; updated: number; total: number } => {
    const existing = getSmsRecipientReports();
    const nextList = [...existing];
    const trackingIndexMap = new Map<string, number>();
    const compositeIndexMap = new Map<string, number>();

    nextList.forEach((item, idx) => {
        if (item.trackingCode) {
            trackingIndexMap.set(`${toEnglishDigitsSms(item.campaignCode).trim()}__${item.trackingCode.trim()}`, idx);
        }
        const compKey = `${toEnglishDigitsSms(item.campaignCode).trim()}__${normalizeIranPhone10(item.recipientNumber)}__${toEnglishDigitsSms(item.sentAt).trim()}`;
        compositeIndexMap.set(compKey, idx);
    });

    let added = 0;
    let updated = 0;
    const newlyAdded: SmsCampaignRecipientReport[] = [];
    const newlyAddedTrackMap = new Map<string, number>();
    const newlyAddedCompMap = new Map<string, number>();

    incoming.forEach((rec, i) => {
        const cleanCampaignCode = toEnglishDigitsSms(rec.campaignCode).trim();
        const cleanTracking = String(rec.trackingCode || '').trim();
        const cleanPhone = formatIranPhone09(rec.recipientNumber);
        const cleanPhone10 = normalizeIranPhone10(cleanPhone);
        const cleanSentAt = String(rec.sentAt || '').trim();

        const trackKey = cleanTracking ? `${cleanCampaignCode}__${cleanTracking}` : '';
        const compKey = `${cleanCampaignCode}__${cleanPhone10}__${toEnglishDigitsSms(cleanSentAt).trim()}`;

        const matchExistingIdx =
            (trackKey && trackingIndexMap.has(trackKey) ? trackingIndexMap.get(trackKey) : undefined) ??
            compositeIndexMap.get(compKey);

        if (matchExistingIdx !== undefined) {
            nextList[matchExistingIdx] = {
                ...nextList[matchExistingIdx],
                recipientNumber: cleanPhone,
                sentAt: cleanSentAt || nextList[matchExistingIdx].sentAt,
                sendStatus: rec.sendStatus || nextList[matchExistingIdx].sendStatus,
                deliveryStatus: rec.deliveryStatus || nextList[matchExistingIdx].deliveryStatus,
                trackingCode: cleanTracking || nextList[matchExistingIdx].trackingCode,
                campaignCode: cleanCampaignCode || nextList[matchExistingIdx].campaignCode,
                notes: rec.notes ?? nextList[matchExistingIdx].notes,
            };
            updated++;
        } else {
            const matchNewIdx =
                (trackKey && newlyAddedTrackMap.has(trackKey) ? newlyAddedTrackMap.get(trackKey) : undefined) ??
                newlyAddedCompMap.get(compKey);

            if (matchNewIdx !== undefined) {
                newlyAdded[matchNewIdx] = {
                    ...newlyAdded[matchNewIdx],
                    recipientNumber: cleanPhone,
                    sentAt: cleanSentAt || newlyAdded[matchNewIdx].sentAt,
                    sendStatus: rec.sendStatus || newlyAdded[matchNewIdx].sendStatus,
                    deliveryStatus: rec.deliveryStatus || newlyAdded[matchNewIdx].deliveryStatus,
                    trackingCode: cleanTracking || newlyAdded[matchNewIdx].trackingCode,
                    campaignCode: cleanCampaignCode || newlyAdded[matchNewIdx].campaignCode,
                    notes: rec.notes ?? newlyAdded[matchNewIdx].notes,
                };
            } else {
                const created: SmsCampaignRecipientReport = {
                    id: `sms_rcp_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
                    recipientNumber: cleanPhone,
                    sentAt: cleanSentAt,
                    sendStatus: rec.sendStatus || 'ارسال شده',
                    deliveryStatus: rec.deliveryStatus || 'نامشخص',
                    trackingCode: cleanTracking,
                    campaignCode: cleanCampaignCode,
                    notes: rec.notes || '',
                    createdAt: new Date().toISOString(),
                };
                const idx = newlyAdded.length;
                newlyAdded.push(created);
                if (trackKey) newlyAddedTrackMap.set(trackKey, idx);
                newlyAddedCompMap.set(compKey, idx);
                added++;
            }
        }
    });

    const finalList = [...newlyAdded, ...nextList];
    saveSmsRecipientReports(finalList);
    return { added, updated, total: finalList.length };
};

export const parseRowsToSmsRecipients = (
    rows: string[][],
    fallbackCampaignCode = ''
): Array<Omit<SmsCampaignRecipientReport, 'id'>> => {
    if (rows.length === 0) return [];
    if (detectSmsSpreadsheetKind(rows) === 'campaigns') return [];

    const firstRow = rows[0].map(normalizePersianHeader);
    const hasHeader = firstRow.some(
        (h) =>
            h.includes('شماره گیرنده') ||
            h.includes('موبایل') ||
            h.includes('وضعیت ارسال') ||
            h.includes('وضعیت تحویل') ||
            h.includes('کد اوپراتور') ||
            h.includes('کد اپراتور') ||
            h.includes('کد کمپین') ||
            h.includes('mobile') ||
            h.includes('recipient')
    );

    const headers = hasHeader ? rows[0] : [];
    const dataRows = hasHeader ? rows.slice(1) : rows;

    // Columns from panel export: شماره گیرنده, تاریخ و ساعت, وضعیت ارسال, وضعیت تحویل, کد ارسال, کد اوپراتور
    const idxPhone = hasHeader
        ? findHeaderIndex(headers, ['شماره گیرنده', 'شماره موبایل', 'موبایل', 'گیرنده', 'شماره', 'mobile', 'phone'], 0, false)
        : 0;
    const idxSentAt = hasHeader
        ? findHeaderIndex(headers, ['تاریخ و ساعت', 'زمان ارسال', 'تاریخ ارسال', 'تاریخ', 'date'], 1, false)
        : 1;
    const idxSendStatus = hasHeader
        ? findHeaderIndex(headers, ['وضعیت ارسال', 'send status'], 2, false)
        : 2;
    const idxDeliveryStatus = hasHeader
        ? findHeaderIndex(headers, ['وضعیت تحویل', 'وضعیت دلیوری', 'دلیوری', 'delivery status'], 3, false)
        : 3;
    const idxTrackingCode = hasHeader
        ? findHeaderIndex(headers, ['کد ارسال', 'کد پیگیری', 'شناسه پیامک', 'tracking'], 4, false)
        : 4;
    const idxCampaignCode = hasHeader
        ? findHeaderIndex(headers, ['کد اوپراتور', 'کد اپراتور', 'کد کمپین', 'شناسه کمپین', 'campaign code', 'operator code'], 5, false)
        : 5;
    const idxNotes = hasHeader ? findHeaderIndex(headers, ['توضیحات', 'notes'], -1, false) : 6;

    const cleanFallbackCode = toEnglishDigitsSms(fallbackCampaignCode).trim();
    const results: Array<Omit<SmsCampaignRecipientReport, 'id'>> = [];

    dataRows.forEach((row) => {
        if (!row || row.length === 0) return;
        const getCell = (idx: number) => (idx >= 0 && idx < row.length ? String(row[idx] ?? '').trim() : '');
        const rawPhone = getCell(idxPhone);
        if (!rawPhone || normalizeIranPhone10(rawPhone).length < 7) return;

        const campaignCode = toEnglishDigitsSms(getCell(idxCampaignCode) || cleanFallbackCode).trim();

        results.push({
            recipientNumber: formatIranPhone09(rawPhone),
            sentAt: getCell(idxSentAt),
            sendStatus: getCell(idxSendStatus) || 'ارسال شده',
            deliveryStatus: getCell(idxDeliveryStatus) || 'نامشخص',
            trackingCode: getCell(idxTrackingCode),
            campaignCode,
            notes: idxNotes >= 0 ? getCell(idxNotes) : '',
        });
    });

    return results;
};

export const parseSpreadsheetToSmsRecipients = async (
    file: File,
    fallbackCampaignCode = ''
): Promise<Array<Omit<SmsCampaignRecipientReport, 'id'>>> => {
    const rows = await parseSpreadsheetFileToRows(file);
    return parseRowsToSmsRecipients(rows, fallbackCampaignCode);
};

export const exportSmsRecipientsToCsv = (
    reports: SmsCampaignRecipientReport[],
    fileNamePrefix = 'sms_recipient_reports'
): void => {
    const headers = ['شماره گیرنده', 'تاریخ و ساعت', 'وضعیت ارسال', 'وضعیت تحویل', 'کد ارسال', 'کد اوپراتور'];
    const rows = reports.map((r) => [
        `"${r.recipientNumber}"`,
        `"${r.sentAt}"`,
        `"${r.sendStatus}"`,
        `"${r.deliveryStatus}"`,
        `"${r.trackingCode}"`,
        `"${r.campaignCode}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([new Uint8Array([0xef, 0xbb, 0xbf]), csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${fileNamePrefix}_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
};

export const exportSmsRecipientsToExcel = (
    reports: SmsCampaignRecipientReport[],
    campaignTitleMap?: Map<string, string>,
    fileNamePrefix = 'sms_recipient_reports'
): void => {
    const data = reports.map((r) => ({
        'شماره گیرنده': r.recipientNumber,
        'تاریخ و ساعت': r.sentAt,
        'وضعیت ارسال': r.sendStatus,
        'وضعیت تحویل': r.deliveryStatus,
        'کد ارسال': r.trackingCode,
        'کد اوپراتور': r.campaignCode,
        ...(campaignTitleMap ? { 'عنوان کمپین': campaignTitleMap.get(toEnglishDigitsSms(r.campaignCode).trim()) || '-' } : {}),
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'گزارش ارسال به مخاطبین');
    XLSX.writeFile(wb, `${fileNamePrefix}_${new Date().toISOString().slice(0, 10)}.xlsx`);
};

// --- Integration & Delivery Classification Helpers ---

export type DeliveryCategory = 'DELIVERED' | 'UNDELIVERED' | 'OPERATOR_REJECTED' | 'BLACKLIST' | 'PENDING';

export const classifyDeliveryStatus = (deliveryStatus: string, sendStatus: string): DeliveryCategory => {
    const d = normalizePersianHeader(deliveryStatus);
    const s = normalizePersianHeader(sendStatus);

    if (s.includes('ارسال نشده') || s.includes('لغو')) {
        if (d.includes('بلک') || d.includes('لغو')) return 'BLACKLIST';
        return 'UNDELIVERED';
    }
    if (d.includes('رسیده به گوشی') || (d.includes('رسیده') && !d.includes('نرسیده')) || d.includes('تحویل شد')) {
        return 'DELIVERED';
    }
    if (d.includes('عدم پذیرش') || d.includes('رد') || d.includes('نامعتبر')) {
        return 'OPERATOR_REJECTED';
    }
    if (d.includes('بلک') || d.includes('لیست سیاه')) {
        return 'BLACKLIST';
    }
    if (d.includes('نرسیده') || d.includes('خطا') || d.includes('ناموفق')) {
        return 'UNDELIVERED';
    }
    return 'PENDING';
};

export interface CampaignDeliveryBreakdown {
    campaignCode: string;
    total: number;
    sent: number;
    delivered: number;
    undelivered: number;
    operatorRejected: number;
    blacklist: number;
    pending: number;
    deliveryRate: number;
}

export const computeDeliveryBreakdownByCampaign = (
    recipients: SmsCampaignRecipientReport[]
): Map<string, CampaignDeliveryBreakdown> => {
    const map = new Map<string, CampaignDeliveryBreakdown>();
    recipients.forEach((rec) => {
        const code = toEnglishDigitsSms(rec.campaignCode || '').trim() || 'بدون_کد';
        let entry = map.get(code);
        if (!entry) {
            entry = {
                campaignCode: code,
                total: 0,
                sent: 0,
                delivered: 0,
                undelivered: 0,
                operatorRejected: 0,
                blacklist: 0,
                pending: 0,
                deliveryRate: 0,
            };
            map.set(code, entry);
        }
        entry.total += 1;
        const normSend = normalizePersianHeader(rec.sendStatus);
        if (normSend.includes('ارسال شده') || (!normSend.includes('ارسال نشده') && normSend !== '')) {
            entry.sent += 1;
        }
        const cat = classifyDeliveryStatus(rec.deliveryStatus, rec.sendStatus);
        if (cat === 'DELIVERED') entry.delivered += 1;
        else if (cat === 'UNDELIVERED') entry.undelivered += 1;
        else if (cat === 'OPERATOR_REJECTED') entry.operatorRejected += 1;
        else if (cat === 'BLACKLIST') entry.blacklist += 1;
        else entry.pending += 1;
    });

    map.forEach((entry) => {
        entry.deliveryRate = entry.total > 0 ? Math.round((entry.delivered / entry.total) * 1000) / 10 : 0;
    });

    return map;
};

export const syncCampaignFromRecipientLogs = (campaignCode: string): SmsCampaignReport | null => {
    const normCode = toEnglishDigitsSms(campaignCode).trim();
    if (!normCode) return null;

    const campaigns = getSmsCampaignReports();
    const recipients = getSmsRecipientReports(normCode);
    if (recipients.length === 0) return null;

    const breakdown = computeDeliveryBreakdownByCampaign(recipients).get(normCode);
    if (!breakdown) return null;

    const existing = campaigns.find((c) => toEnglishDigitsSms(c.code).trim() === normCode);
    if (existing) {
        const nextSent = breakdown.sent;
        const nextRequested = Math.max(existing.requestedCount || 0, breakdown.total);
        const updatedCampaign: SmsCampaignReport = {
            ...existing,
            requestedCount: nextRequested,
            sentCount: nextSent,
            unsentCount: Math.max(0, breakdown.total - nextSent),
        };
        saveSmsCampaignReports(campaigns.map((c) => (c.id == existing.id ? updatedCampaign : c)));
        return updatedCampaign;
    }

    const firstTime = recipients[0]?.sentAt || '';
    const newCampaign: SmsCampaignReport = {
        id: normCode,
        code: normCode,
        title: `کمپین پیامکی ${normCode}`,
        messageText: '',
        partCount: 1,
        requestedTime: firstTime,
        sentTime: firstTime,
        requestedCount: breakdown.total,
        sentCount: breakdown.sent,
        unsentCount: Math.max(0, breakdown.total - breakdown.sent),
        notes: 'ایجاد شده به صورت خودکار از گزارش ارسال به مخاطبین',
        senderNumber: '2170002104',
    };
    saveSmsCampaignReports([newCampaign, ...campaigns]);
    return newCampaign;
};

export const getSmsRecipientsForPhone = (phone: string): Array<SmsCampaignRecipientReport & { campaignTitle?: string }> => {
    const target10 = normalizeIranPhone10(phone);
    if (!target10 || target10.length < 7) return [];

    const campaigns = getSmsCampaignReports();
    const titleMap = new Map<string, string>();
    campaigns.forEach((c) => titleMap.set(toEnglishDigitsSms(c.code).trim(), c.title));

    return getSmsRecipientReports()
        .filter((r) => normalizeIranPhone10(r.recipientNumber) === target10)
        .map((r) => ({
            ...r,
            campaignTitle: titleMap.get(toEnglishDigitsSms(r.campaignCode).trim()),
        }));
};

// --- Time Comparison & Campaign Correlation Engine ---

export interface ParsedSmsTimestamp {
    raw: string;
    calendar: 'jalali' | 'gregorian';
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    hasTime: boolean;
    jdn: number;
    totalMinutes: number;
}

export type TimeRelationStatus = 'STRONG_MATCH' | 'PROBABLE_MATCH' | 'MISMATCH' | 'UNKNOWN';

export interface CampaignTimeComparison {
    status: TimeRelationStatus;
    isRelated: boolean;
    minDiffMinutes: number | null;
    avgDiffMinutes: number | null;
    maxDiffMinutes: number | null;
    matchedCount: number;
    evaluatedCount: number;
    comparedAgainst: 'sentTime' | 'requestedTime' | 'both' | 'none';
    summaryFa: string;
}

export interface CampaignTimeCandidate {
    campaign: SmsCampaignReport;
    comparison: CampaignTimeComparison;
    diffMinutes: number;
}

const gregorianToJdn = (gy: number, gm: number, gd: number): number => {
    const a = Math.floor((14 - gm) / 12);
    const y = gy + 4800 - a;
    const m = gm + 12 * a - 3;
    return (
        gd +
        Math.floor((153 * m + 2) / 5) +
        365 * y +
        Math.floor(y / 4) -
        Math.floor(y / 100) +
        Math.floor(y / 400) -
        32045
    );
};

const jalaliYearStartJdnCache = new Map<number, number>();
const persianCalFormatter = (() => {
    try {
        return new Intl.DateTimeFormat('en-US-u-ca-persian', {
            timeZone: 'UTC',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
        });
    } catch {
        return null;
    }
})();

const getJalaliYearStartJdn = (jy: number): number => {
    const cached = jalaliYearStartJdnCache.get(jy);
    if (cached !== undefined) return cached;

    // Approximate March 20/21 of jy + 621
    let gMs = Date.UTC(jy + 621, 2, 21, 12, 0, 0);
    if (persianCalFormatter) {
        try {
            for (let step = 0; step < 8; step++) {
                const parts = persianCalFormatter.formatToParts(new Date(gMs));
                const py = Number(parts.find((p) => p.type === 'year')?.value);
                const pm = Number(parts.find((p) => p.type === 'month')?.value);
                const pd = Number(parts.find((p) => p.type === 'day')?.value);
                if (!Number.isFinite(py) || !Number.isFinite(pm) || !Number.isFinite(pd)) break;
                if (py === jy && pm === 1 && pd === 1) {
                    const d = new Date(gMs);
                    const jdn = gregorianToJdn(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
                    jalaliYearStartJdnCache.set(jy, jdn);
                    return jdn;
                }
                const dayDelta = (jy - py) * 365 + (1 - pm) * 30 + (1 - pd);
                gMs += dayDelta * 86400000;
            }
        } catch {
            // fallback below
        }
    }

    const fallbackJdn = gregorianToJdn(jy + 621, 3, 21);
    jalaliYearStartJdnCache.set(jy, fallbackJdn);
    return fallbackJdn;
};

const jalaliToJdn = (jy: number, jm: number, jd: number): number => {
    const startJdn = getJalaliYearStartJdn(jy);
    const offset = (jm <= 7 ? (jm - 1) * 31 : (jm - 1) * 30 + 6) + (jd - 1);
    return startJdn + offset;
};

export const parseSmsTimestamp = (raw: string | undefined | null): ParsedSmsTimestamp | null => {
    const normalized = toEnglishDigitsSms(String(raw ?? ''))
        .replace(/[\u200c\u200f]/g, ' ')
        .trim();
    if (!normalized) return null;

    // Match YYYY/MM/DD or YYYY-MM-DD anywhere in the string
    const dateMatch = normalized.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (!dateMatch) return null;

    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    const day = Number(dateMatch[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;

    const isJalali = year >= 1200 && year <= 1650;
    const isGregorian = year >= 1900 && year <= 2300;
    if (!isJalali && !isGregorian) return null;

    const withoutDate = normalized.replace(dateMatch[0], ' ');
    const timeMatch = withoutDate.match(/(\d{1,2}):(\d{2})(?::\d{2})?/);
    const hasTime = Boolean(timeMatch);
    let hour = timeMatch ? Number(timeMatch[1]) : 12;
    let minute = timeMatch ? Number(timeMatch[2]) : 0;
    if (hour < 0 || hour > 23) hour = 12;
    if (minute < 0 || minute > 59) minute = 0;

    const jdn = isJalali ? jalaliToJdn(year, month, day) : gregorianToJdn(year, month, day);
    const totalMinutes = jdn * 1440 + hour * 60 + minute;

    return {
        raw: String(raw ?? '').trim(),
        calendar: isJalali ? 'jalali' : 'gregorian',
        year,
        month,
        day,
        hour,
        minute,
        hasTime,
        jdn,
        totalMinutes,
    };
};

export const formatMinutesDeltaFa = (minutes: number): string => {
    const m = Math.max(0, Math.round(minutes));
    if (m === 0) return '۰ دقیقه (دقیقاً هم‌زمان)';
    if (m < 60) return `${m.toLocaleString('fa-IR')} دقیقه`;
    const hours = Math.floor(m / 60);
    const remMin = m % 60;
    if (hours < 24) {
        return remMin > 0
            ? `${hours.toLocaleString('fa-IR')} ساعت و ${remMin.toLocaleString('fa-IR')} دقیقه`
            : `${hours.toLocaleString('fa-IR')} ساعت`;
    }
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0
        ? `${days.toLocaleString('fa-IR')} روز و ${remHours.toLocaleString('fa-IR')} ساعت`
        : `${days.toLocaleString('fa-IR')} روز`;
};

export const compareCampaignAndRecipientTimes = (
    campaign: Pick<SmsCampaignReport, 'sentTime' | 'requestedTime' | 'title' | 'code'>,
    recipients: Array<Pick<SmsCampaignRecipientReport, 'sentAt'>>
): CampaignTimeComparison => {
    const campSent = parseSmsTimestamp(campaign.sentTime);
    const campReq = parseSmsTimestamp(campaign.requestedTime);

    if (!campSent && !campReq) {
        return {
            status: 'UNKNOWN',
            isRelated: false,
            minDiffMinutes: null,
            avgDiffMinutes: null,
            maxDiffMinutes: null,
            matchedCount: 0,
            evaluatedCount: 0,
            comparedAgainst: 'none',
            summaryFa: 'زمان ارسال در اطلاعات کمپین ثبت نشده است.',
        };
    }

    const validRecipients = recipients
        .map((r) => parseSmsTimestamp(r.sentAt))
        .filter((ts): ts is ParsedSmsTimestamp => ts !== null);

    if (validRecipients.length === 0) {
        return {
            status: 'UNKNOWN',
            isRelated: false,
            minDiffMinutes: null,
            avgDiffMinutes: null,
            maxDiffMinutes: null,
            matchedCount: 0,
            evaluatedCount: 0,
            comparedAgainst: campSent && campReq ? 'both' : campSent ? 'sentTime' : 'requestedTime',
            summaryFa: 'تاریخ و ساعت معتبری در گزارش مخاطبین برای مقایسه وجود ندارد.',
        };
    }

    const campHasTime = Boolean(campSent?.hasTime || campReq?.hasTime);
    const recHasTime = validRecipients.some((r) => r.hasTime);

    let minDiff = Infinity;
    let maxDiff = 0;
    let sumDiff = 0;
    let strongCount = 0;
    let probableCount = 0;
    let sameDayCount = 0;

    validRecipients.forEach((rec) => {
        const diffSent = campSent ? Math.abs(rec.totalMinutes - campSent.totalMinutes) : Infinity;
        const diffReq = campReq ? Math.abs(rec.totalMinutes - campReq.totalMinutes) : Infinity;
        let diff = Math.min(diffSent, diffReq);

        // If recipient falls strictly inside [requestedTime, sentTime] dispatch window, treat as 0 window delta
        if (campReq && campSent && rec.hasTime && campReq.hasTime && campSent.hasTime) {
            const winStart = Math.min(campReq.totalMinutes, campSent.totalMinutes) - 2;
            const winEnd = Math.max(campReq.totalMinutes, campSent.totalMinutes) + 5;
            if (rec.totalMinutes >= winStart && rec.totalMinutes <= winEnd) {
                diff = Math.min(diff, 2);
            }
        }

        const sameDay =
            (campSent && rec.jdn === campSent.jdn) || (campReq && rec.jdn === campReq.jdn);
        if (sameDay) sameDayCount++;

        if (diff < minDiff) minDiff = diff;
        if (diff > maxDiff) maxDiff = diff;
        sumDiff += diff;

        if (diff <= 15) strongCount++;
        if (diff <= 120) probableCount++;
    });

    const evaluatedCount = validRecipients.length;
    const avgDiffMinutes = Math.round(sumDiff / evaluatedCount);
    const comparedAgainst: CampaignTimeComparison['comparedAgainst'] =
        campSent && campReq ? 'both' : campSent ? 'sentTime' : 'requestedTime';

    if (!campHasTime || !recHasTime) {
        if (sameDayCount / evaluatedCount >= 0.7) {
            return {
                status: 'PROBABLE_MATCH',
                isRelated: true,
                minDiffMinutes: 0,
                avgDiffMinutes: 0,
                maxDiffMinutes: 0,
                matchedCount: sameDayCount,
                evaluatedCount,
                comparedAgainst,
                summaryFa: 'تاریخ ارسال کمپین و گزارش مخاطبین در یک روز است (ساعت دقیق ثبت نشده).',
            };
        }
        return {
            status: 'MISMATCH',
            isRelated: false,
            minDiffMinutes: minDiff === Infinity ? null : minDiff,
            avgDiffMinutes,
            maxDiffMinutes: maxDiff,
            matchedCount: sameDayCount,
            evaluatedCount,
            comparedAgainst,
            summaryFa: `تاریخ ارسال کمپین (${campaign.sentTime || campaign.requestedTime}) با تاریخ ارسال مخاطبین همخوانی ندارد.`,
        };
    }

    if (strongCount / evaluatedCount >= 0.7 || avgDiffMinutes <= 15) {
        return {
            status: 'STRONG_MATCH',
            isRelated: true,
            minDiffMinutes: minDiff,
            avgDiffMinutes,
            maxDiffMinutes: maxDiff,
            matchedCount: strongCount,
            evaluatedCount,
            comparedAgainst,
            summaryFa:
                avgDiffMinutes === 0
                    ? `مرتبط قطعی: زمان ارسال کمپین با تمام ${evaluatedCount.toLocaleString('fa-IR')} مخاطب دقیقاً منطبق است.`
                    : `مرتبط قطعی: میانگین اختلاف زمان ارسال فقط ${formatMinutesDeltaFa(avgDiffMinutes)} است.`,
        };
    }

    if (probableCount / evaluatedCount >= 0.6 || avgDiffMinutes <= 120) {
        return {
            status: 'PROBABLE_MATCH',
            isRelated: true,
            minDiffMinutes: minDiff,
            avgDiffMinutes,
            maxDiffMinutes: maxDiff,
            matchedCount: probableCount,
            evaluatedCount,
            comparedAgainst,
            summaryFa: `مرتبط (بازه نزدیک): میانگین اختلاف زمان ارسال ${formatMinutesDeltaFa(avgDiffMinutes)} است.`,
        };
    }

    const sampleRecTime = recipients[0]?.sentAt || '';
    return {
        status: 'MISMATCH',
        isRelated: false,
        minDiffMinutes: minDiff,
        avgDiffMinutes,
        maxDiffMinutes: maxDiff,
        matchedCount: probableCount,
        evaluatedCount,
        comparedAgainst,
        summaryFa: `نامرتبط از نظر زمان ارسال: زمان کمپین (${campaign.sentTime || campaign.requestedTime}) با زمان مخاطبین (${sampleRecTime}) به اندازه ${formatMinutesDeltaFa(avgDiffMinutes)} اختلاف دارد.`,
    };
};

export const findRelatedCampaignsByTime = (
    recipients: Array<Pick<SmsCampaignRecipientReport, 'sentAt'>>,
    campaigns: SmsCampaignReport[],
    maxAvgDiffMinutes = 120
): CampaignTimeCandidate[] => {
    if (!recipients.length || !campaigns.length) return [];

    const candidates: CampaignTimeCandidate[] = [];
    campaigns.forEach((campaign) => {
        const comparison = compareCampaignAndRecipientTimes(campaign, recipients);
        if (comparison.status === 'UNKNOWN' || comparison.avgDiffMinutes === null) return;
        if (comparison.isRelated || comparison.avgDiffMinutes <= maxAvgDiffMinutes) {
            candidates.push({
                campaign,
                comparison,
                diffMinutes: comparison.avgDiffMinutes,
            });
        }
    });

    return candidates.sort((a, b) => a.diffMinutes - b.diffMinutes);
};

export const reassignRecipientsCampaignCode = (
    fromCampaignCode: string,
    toCampaignCode: string
): number => {
    const normFrom = toEnglishDigitsSms(fromCampaignCode).trim();
    const normTo = toEnglishDigitsSms(toCampaignCode).trim();
    if (!normTo || normFrom === normTo) return 0;

    const list = getSmsRecipientReports();
    let changed = 0;
    const updated = list.map((r) => {
        if (toEnglishDigitsSms(r.campaignCode).trim() === normFrom) {
            changed++;
            return { ...r, campaignCode: normTo };
        }
        return r;
    });
    if (changed > 0) {
        saveSmsRecipientReports(updated);
    }
    return changed;
};


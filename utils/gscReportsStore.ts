import * as XLSX from 'xlsx';
import type {
    GscDateRow,
    GscFilterMeta,
    GscMetricRow,
    GscReportUpload,
} from '../types';
import { syncCollectionToMysql } from '../services/mysqlAppStoreClient';

export const GSC_REPORTS_UPDATED_EVENT = 'gsc_reports_updated_event';
const STORAGE_KEY = 'autolead_gsc_reports_v1';

// --- Digit & Header Normalization ---

export const toEnglishDigitsGsc = (str: string): string => {
    const persian = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
    const arabic = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    let out = String(str ?? '');
    for (let i = 0; i < 10; i++) {
        out = out.replace(new RegExp(persian[i], 'g'), String(i)).replace(new RegExp(arabic[i], 'g'), String(i));
    }
    return out;
};

const normHeader = (text: unknown): string => {
    return toEnglishDigitsGsc(String(text ?? ''))
        .replace(/^\uFEFF/, '')
        .replace(/[\u200c\u200f]/g, ' ')
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
};

const parseNum = (val: unknown): number => {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    const cleaned = toEnglishDigitsGsc(String(val ?? ''))
        .replace(/[,٬\s]/g, '')
        .replace(/[%٪]/g, '')
        .trim();
    if (!cleaned) return 0;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : 0;
};

const parseCtrPercent = (val: unknown, clicks: number, impressions: number): number => {
    if (typeof val === 'string') {
        const s = toEnglishDigitsGsc(val).trim();
        if (s.includes('%') || s.includes('٪')) {
            return Math.round(parseNum(s) * 100) / 100;
        }
        const n = parseNum(s);
        // Excel sometimes exports CTR as decimal e.g. 0.0425 without % sign
        if (n > 0 && n <= 1 && impressions > 0 && clicks / impressions <= 1) {
            const expectedPct = (clicks / impressions) * 100;
            if (Math.abs(n * 100 - expectedPct) < Math.abs(n - expectedPct)) {
                return Math.round(n * 10000) / 100;
            }
        }
        return Math.round(n * 100) / 100;
    }
    if (typeof val === 'number') {
        if (val > 0 && val <= 1 && impressions > 0) {
            const expectedPct = (clicks / impressions) * 100;
            if (Math.abs(val * 100 - expectedPct) < Math.abs(val - expectedPct)) {
                return Math.round(val * 10000) / 100;
            }
        }
        return Math.round(val * 100) / 100;
    }
    return impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0;
};

// --- Storage CRUD ---

export const getGscReports = (): GscReportUpload[] => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

export const saveGscReports = (reports: GscReportUpload[]): void => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(reports));
        syncCollectionToMysql('gsc_reports', reports);
        window.dispatchEvent(new Event(GSC_REPORTS_UPDATED_EVENT));
    } catch (e) {
        console.error('Failed to save GSC reports', e);
    }
};

export const addGscReport = (report: Omit<GscReportUpload, 'id'>): GscReportUpload => {
    const existing = getGscReports();
    const created: GscReportUpload = {
        ...report,
        id: `gsc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    };
    saveGscReports([created, ...existing]);
    return created;
};

export const updateGscReport = (id: string, patch: Partial<GscReportUpload>): void => {
    const existing = getGscReports();
    const updated = existing.map((r) => (r.id === id ? { ...r, ...patch } : r));
    saveGscReports(updated);
};

export const deleteGscReport = (id: string): void => {
    const existing = getGscReports();
    saveGscReports(existing.filter((r) => r.id !== id));
};

export const clearAllGscReports = (): void => {
    try {
        localStorage.removeItem(STORAGE_KEY);
        syncCollectionToMysql('gsc_reports', [], true);
        window.dispatchEvent(new Event(GSC_REPORTS_UPDATED_EVENT));
    } catch (e) {
        console.error('Failed to clear GSC reports', e);
    }
};

export const detectGscSpikeDates = (
    dates: GscDateRow[],
    multiplier: number = 5
): { spikeDates: Set<string>; medianClicks: number; medianImpressions: number } => {
    const spikeDates = new Set<string>();
    if (!dates || dates.length < 5) {
        return { spikeDates, medianClicks: 0, medianImpressions: 0 };
    }

    const nonZeroImp = dates.map((d) => d.impressions).filter((n) => n > 0).sort((a, b) => a - b);
    const nonZeroClicks = dates.map((d) => d.clicks).filter((n) => n > 0).sort((a, b) => a - b);

    const medianImpressions = nonZeroImp.length > 0 ? nonZeroImp[Math.floor(nonZeroImp.length / 2)] : 0;
    const medianClicks = nonZeroClicks.length > 0 ? nonZeroClicks[Math.floor(nonZeroClicks.length / 2)] : 0;

    const impThreshold = Math.max(medianImpressions * multiplier, 1000);
    const clickThreshold = Math.max(medianClicks * multiplier, 100);

    dates.forEach((d) => {
        if (
            (medianImpressions > 0 && d.impressions > impThreshold) ||
            (medianClicks > 0 && d.clicks > clickThreshold)
        ) {
            spikeDates.add(d.date);
        }
    });

    return { spikeDates, medianClicks, medianImpressions };
};

// --- Multi-Sheet GSC Excel & CSV Parser ---

type GscSheetKind = 'queries' | 'pages' | 'countries' | 'devices' | 'dates' | 'searchAppearances' | 'filters' | 'unknown';

const classifySheetName = (name: string): GscSheetKind => {
    const n = normHeader(name);
    if (n.includes('quer') || n.includes('عبارت') || n.includes('جستجو') || n.includes('کلمه')) return 'queries';
    if (n.includes('page') || n.includes('صفح')) return 'pages';
    if (n.includes('countr') || n.includes('کشور')) return 'countries';
    if (n.includes('device') || n.includes('دستگاه')) return 'devices';
    if (n.includes('date') || n.includes('تاریخ') || n.includes('نمودار') || n.includes('chart')) return 'dates';
    if (n.includes('appearance') || n.includes('ظاهر')) return 'searchAppearances';
    if (n.includes('filter') || n.includes('فیلتر')) return 'filters';
    return 'unknown';
};

const findColIdx = (headers: string[], candidates: string[]): number => {
    for (const c of candidates) {
        const idx = headers.findIndex((h) => h === c);
        if (idx !== -1) return idx;
    }
    for (const c of candidates) {
        const idx = headers.findIndex((h) => h.includes(c));
        if (idx !== -1) return idx;
    }
    return -1;
};

const inferKindFromHeaders = (headers: string[]): GscSheetKind => {
    if (headers.some((h) => h.includes('filter') || h.includes('فیلتر'))) return 'filters';
    if (headers.some((h) => h.includes('top queries') || h === 'query' || h === 'queries' || h.includes('عبارت'))) return 'queries';
    if (headers.some((h) => h.includes('top pages') || h === 'page' || h === 'pages' || h.includes('صفحات'))) return 'pages';
    if (headers.some((h) => h.includes('countr') || h.includes('کشور'))) return 'countries';
    if (headers.some((h) => h.includes('device') || h.includes('دستگاه'))) return 'devices';
    if (headers.some((h) => h === 'date' || h.includes('تاریخ'))) return 'dates';
    if (headers.some((h) => h.includes('appearance') || h.includes('ظاهر'))) return 'searchAppearances';
    return 'unknown';
};

const parseMetricSheet = (rows: any[][]): GscMetricRow[] => {
    if (!rows || rows.length < 2) return [];
    const headers = rows[0].map(normHeader);

    const idxClicks = findColIdx(headers, ['clicks', 'کلیک', 'کلیک‌ها']);
    const idxImp = findColIdx(headers, ['impressions', 'نمایش', 'نمایش‌ها', 'ایمپرشن']);
    const idxCtr = findColIdx(headers, ['ctr', 'نرخ کلیک']);
    const idxPos = findColIdx(headers, ['position', 'جایگاه', 'رتبه', 'موقعیت']);

    // Primary label column is usually col 0 or the column not matching clicks/imp/ctr/pos
    let idxLabel = findColIdx(headers, [
        'top queries', 'query', 'queries',
        'top pages', 'page', 'pages',
        'country', 'countries',
        'device', 'devices',
        'date', 'dates',
        'search appearance', 'appearance',
        'عبارت', 'صفحه', 'کشور', 'دستگاه', 'تاریخ', 'ظاهر',
    ]);
    if (idxLabel === -1) {
        idxLabel = headers.findIndex((_, i) => i !== idxClicks && i !== idxImp && i !== idxCtr && i !== idxPos);
        if (idxLabel === -1) idxLabel = 0;
    }

    const metricRows: GscMetricRow[] = [];
    for (let r = 1; r < rows.length; r++) {
        const row = rows[r];
        if (!Array.isArray(row) || row.length === 0) continue;
        const label = String(row[idxLabel] ?? '').trim();
        if (!label) continue;

        const clicks = idxClicks !== -1 ? parseNum(row[idxClicks]) : 0;
        const impressions = idxImp !== -1 ? parseNum(row[idxImp]) : 0;
        const ctr = idxCtr !== -1 ? parseCtrPercent(row[idxCtr], clicks, impressions) : (impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0);
        const position = idxPos !== -1 ? Math.round(parseNum(row[idxPos]) * 100) / 100 : 0;

        metricRows.push({ label, clicks, impressions, ctr, position });
    }
    return metricRows;
};

const parseFiltersSheet = (rows: any[][]): GscFilterMeta[] => {
    if (!rows || rows.length === 0) return [];
    const headers = rows[0].map(normHeader);
    const hasFilterHeader = headers.some((h) => h.includes('filter') || h.includes('فیلتر'));
    const startIdx = hasFilterHeader ? 1 : 0;

    const list: GscFilterMeta[] = [];
    for (let r = startIdx; r < rows.length; r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;
        const filter = String(row[0] ?? '').trim();
        const value = String(row[1] ?? '').trim();
        if (filter || value) {
            list.push({ filter, value });
        }
    }
    return list;
};

const computeTotals = (
    dates: GscDateRow[],
    queries: GscMetricRow[],
    pages: GscMetricRow[],
    devices: GscMetricRow[],
    countries: GscMetricRow[]
) => {
    // Prefer Dates -> Devices -> Countries -> Pages -> Queries because Queries/Pages in GSC are capped at 1000 rows while Dates/Devices cover full property totals
    const source: Array<{ clicks: number; impressions: number; position: number }> =
        dates.length > 0
            ? dates
            : devices.length > 0
              ? devices
              : countries.length > 0
                ? countries
                : pages.length > 0
                  ? pages
                  : queries;

    let clicks = 0;
    let impressions = 0;
    let weightedPosSum = 0;
    let plainPosSum = 0;

    source.forEach((row) => {
        clicks += row.clicks || 0;
        impressions += row.impressions || 0;
        weightedPosSum += (row.position || 0) * (row.impressions || 0);
        plainPosSum += row.position || 0;
    });

    const avgCtr = impressions > 0 ? Math.round((clicks / impressions) * 10000) / 100 : 0;
    const avgPosition =
        impressions > 0
            ? Math.round((weightedPosSum / impressions) * 100) / 100
            : source.length > 0
              ? Math.round((plainPosSum / source.length) * 100) / 100
              : 0;

    return { clicks, impressions, avgCtr, avgPosition };
};

// --- Browser-native ZIP Extractor (STORE + DEFLATE via DecompressionStream) ---

interface ZipEntryBytes {
    name: string;
    bytes: Uint8Array;
}

const inflateDeflateRaw = async (compressed: Uint8Array): Promise<Uint8Array> => {
    if (typeof DecompressionStream === 'undefined') {
        throw new Error('مرورگر شما از باز کردن فایل‌های ZIP فشرده پشتیبانی نمی‌کند. لطفاً فایل‌ها را Extract کرده و فایل‌های CSV را انتخاب کنید.');
    }
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([copy]).stream().pipeThrough(ds);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
};

export const extractZipEntries = async (buffer: ArrayBuffer): Promise<ZipEntryBytes[]> => {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);

    // Find End of Central Directory (EOCD) signature 0x06054b50
    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
        if (view.getUint32(i, true) === 0x06054b50) {
            eocdOffset = i;
            break;
        }
    }
    if (eocdOffset === -1) {
        throw new Error('ساختار فایل ZIP معتبر نیست.');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    let cdOffset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder('utf-8');
    const entries: ZipEntryBytes[] = [];

    for (let idx = 0; idx < totalEntries; idx++) {
        if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) {
            break;
        }

        const compressionMethod = view.getUint16(cdOffset + 10, true);
        const compressedSize = view.getUint32(cdOffset + 20, true);
        const fileNameLength = view.getUint16(cdOffset + 28, true);
        const extraLength = view.getUint16(cdOffset + 30, true);
        const commentLength = view.getUint16(cdOffset + 32, true);
        const localHeaderOffset = view.getUint32(cdOffset + 42, true);

        const rawName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + fileNameLength));
        cdOffset += 46 + fileNameLength + extraLength + commentLength;

        const baseName = rawName.split('/').pop() || rawName;
        if (
            rawName.endsWith('/') ||
            rawName.includes('__MACOSX/') ||
            baseName.startsWith('._') ||
            baseName === '.DS_Store'
        ) {
            continue;
        }

        if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
            continue;
        }

        const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
        const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const compressedSlice = bytes.subarray(dataStart, dataStart + compressedSize);

        let uncompressedBytes: Uint8Array;
        if (compressionMethod === 0) {
            uncompressedBytes = compressedSlice;
        } else if (compressionMethod === 8) {
            uncompressedBytes = await inflateDeflateRaw(compressedSlice);
        } else {
            continue;
        }

        entries.push({ name: baseName, bytes: uncompressedBytes });
    }

    return entries;
};

const readWorkbookFromBytes = (bytes: Uint8Array, fileName: string): XLSX.WorkBook => {
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
        const utf8Text = new TextDecoder('utf-8').decode(bytes);
        return XLSX.read(utf8Text, { type: 'string' });
    }
    return XLSX.read(bytes, { type: 'array' });
};

export const parseGscFiles = async (
    inputFiles: File[]
): Promise<Omit<GscReportUpload, 'id' | 'uploadedAt'>> => {
    if (!inputFiles || inputFiles.length === 0) {
        throw new Error('هیچ فایلی انتخاب نشده است.');
    }

    const dates: GscDateRow[] = [];
    const queries: GscMetricRow[] = [];
    const pages: GscMetricRow[] = [];
    const devices: GscMetricRow[] = [];
    const countries: GscMetricRow[] = [];
    const searchAppearances: GscMetricRow[] = [];
    const filters: GscFilterMeta[] = [];

    const workItems: Array<{ sourceName: string; workbook: XLSX.WorkBook }> = [];

    for (const file of inputFiles) {
        const lower = file.name.toLowerCase();
        const buffer = await file.arrayBuffer();

        if (lower.endsWith('.zip')) {
            const entries = await extractZipEntries(buffer);
            for (const entry of entries) {
                const entryLower = entry.name.toLowerCase();
                if (
                    entryLower.endsWith('.csv') ||
                    entryLower.endsWith('.xlsx') ||
                    entryLower.endsWith('.xls')
                ) {
                    workItems.push({
                        sourceName: entry.name,
                        workbook: readWorkbookFromBytes(entry.bytes, entry.name),
                    });
                }
            }
        } else {
            workItems.push({
                sourceName: file.name,
                workbook: readWorkbookFromBytes(new Uint8Array(buffer), file.name),
            });
        }
    }

    workItems.forEach(({ sourceName, workbook }) => {
        const fileBaseName = sourceName.replace(/\.(xlsx|xls|csv|tsv|txt)$/i, '');

        workbook.SheetNames.forEach((sheetName) => {
            const ws = workbook.Sheets[sheetName];
            if (!ws) return;
            const rawRows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '', raw: false });
            const cleanRows = rawRows.filter(
                (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== '')
            );
            if (cleanRows.length === 0) return;

            // For single-sheet CSVs (where sheetName is usually "Sheet1"), classify by CSV filename first!
            let kind = classifySheetName(sheetName);
            if (kind === 'unknown') {
                kind = classifySheetName(fileBaseName);
            }
            if (kind === 'unknown' && cleanRows.length > 0) {
                kind = inferKindFromHeaders(cleanRows[0].map(normHeader));
            }

            if (kind === 'filters') {
                filters.push(...parseFiltersSheet(cleanRows));
                return;
            }

            const parsed = parseMetricSheet(cleanRows);
            if (kind === 'dates') {
                parsed.forEach((row) =>
                    dates.push({
                        date: row.label,
                        clicks: row.clicks,
                        impressions: row.impressions,
                        ctr: row.ctr,
                        position: row.position,
                    })
                );
            } else if (kind === 'queries') {
                queries.push(...parsed);
            } else if (kind === 'pages') {
                pages.push(...parsed);
            } else if (kind === 'devices') {
                devices.push(...parsed);
            } else if (kind === 'countries') {
                countries.push(...parsed);
            } else if (kind === 'searchAppearances') {
                searchAppearances.push(...parsed);
            } else if (workItems.length === 1 && workbook.SheetNames.length === 1) {
                queries.push(...parsed);
            }
        });
    });

    dates.sort((a, b) => a.date.localeCompare(b.date));

    // Extract domain from Pages URLs if available
    let siteUrl = '';
    if (pages.length > 0) {
        try {
            const firstUrl = new URL(pages[0].label);
            siteUrl = firstUrl.origin;
        } catch {
            // ignore
        }
    }

    // Extract date range label from Filters or Dates
    const dateFilter = filters.find(
        (f) => normHeader(f.filter).includes('date') || normHeader(f.filter).includes('تاریخ')
    );
    let dateRangeLabel = dateFilter?.value || '';
    if (!dateRangeLabel && dates.length > 0) {
        dateRangeLabel = `${dates[0].date} تا ${dates[dates.length - 1].date}`;
    }

    const totals = computeTotals(dates, queries, pages, devices, countries);

    const displayFileName =
        inputFiles.length === 1
            ? inputFiles[0].name
            : `${inputFiles.length} فایل CSV (${inputFiles.map((f) => f.name).slice(0, 3).join('، ')}${inputFiles.length > 3 ? '...' : ''})`;

    const baseName =
        inputFiles.length === 1
            ? inputFiles[0].name.replace(/\.(zip|xlsx|xls|csv)$/i, '')
            : 'گزارش Search Console';

    return {
        title: baseName || 'گزارش Google Search Console',
        fileName: displayFileName,
        siteUrl,
        dateRangeLabel,
        filters,
        totals,
        dates,
        queries,
        pages,
        devices,
        countries,
        searchAppearances,
        notes: '',
    };
};

export const parseGscWorkbookFile = async (
    file: File
): Promise<Omit<GscReportUpload, 'id' | 'uploadedAt'>> => parseGscFiles([file]);

// --- Formatting & Export Helpers ---

export const translateGscDevice = (device: string): string => {
    const d = normHeader(device);
    if (d === 'mobile' || d.includes('موبایل')) return 'موبایل (Mobile)';
    if (d === 'desktop' || d.includes('دسکتاپ')) return 'دسکتاپ (Desktop)';
    if (d === 'tablet' || d.includes('تبلت')) return 'تبلت (Tablet)';
    return device;
};

export const safeDecodeGscUrl = (url: string): string => {
    try {
        return decodeURIComponent(url);
    } catch {
        return url;
    }
};

const jalaliFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});

export const formatGscGregorianToJalali = (isoDate: string): string => {
    const trimmed = String(isoDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return '';
    try {
        const dt = new Date(`${trimmed}T12:00:00Z`);
        if (Number.isNaN(dt.getTime())) return '';
        return jalaliFormatter.format(dt);
    } catch {
        return '';
    }
};

export const exportGscReportToExcel = (report: GscReportUpload): void => {
    const wb = XLSX.utils.book_new();

    const summaryData = [
        { شاخص: 'عنوان گزارش', مقدار: report.title },
        { شاخص: 'دامنه وب‌سایت', مقدار: report.siteUrl || '-' },
        { شاخص: 'بازه زمانی', مقدار: report.dateRangeLabel || '-' },
        { شاخص: 'مجموع کلیک‌ها', مقدار: report.totals.clicks },
        { شاخص: 'مجموع نمایش‌ها (Impressions)', مقدار: report.totals.impressions },
        { شاخص: 'میانگین CTR (%)', مقدار: report.totals.avgCtr },
        { شاخص: 'میانگین جایگاه (Position)', مقدار: report.totals.avgPosition },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryData), 'خلاصه');

    if (report.queries.length > 0) {
        XLSX.utils.book_append_sheet(
            wb,
            XLSX.utils.json_to_sheet(
                report.queries.map((q) => ({
                    'عبارت جستجو': q.label,
                    کلیک: q.clicks,
                    نمایش: q.impressions,
                    'CTR (%)': q.ctr,
                    جایگاه: q.position,
                }))
            ),
            'کلمات کلیدی'
        );
    }

    if (report.pages.length > 0) {
        XLSX.utils.book_append_sheet(
            wb,
            XLSX.utils.json_to_sheet(
                report.pages.map((p) => ({
                    'آدرس صفحه': safeDecodeGscUrl(p.label),
                    کلیک: p.clicks,
                    نمایش: p.impressions,
                    'CTR (%)': p.ctr,
                    جایگاه: p.position,
                }))
            ),
            'صفحات'
        );
    }

    if (report.dates.length > 0) {
        XLSX.utils.book_append_sheet(
            wb,
            XLSX.utils.json_to_sheet(
                report.dates.map((d) => ({
                    تاریخ: d.date,
                    کلیک: d.clicks,
                    نمایش: d.impressions,
                    'CTR (%)': d.ctr,
                    جایگاه: d.position,
                }))
            ),
            'روند روزانه'
        );
    }

    if (report.devices.length > 0) {
        XLSX.utils.book_append_sheet(
            wb,
            XLSX.utils.json_to_sheet(
                report.devices.map((dv) => ({
                    دستگاه: translateGscDevice(dv.label),
                    کلیک: dv.clicks,
                    نمایش: dv.impressions,
                    'CTR (%)': dv.ctr,
                    جایگاه: dv.position,
                }))
            ),
            'دستگاه‌ها'
        );
    }

    if (report.countries.length > 0) {
        XLSX.utils.book_append_sheet(
            wb,
            XLSX.utils.json_to_sheet(
                report.countries.map((c) => ({
                    کشور: c.label,
                    کلیک: c.clicks,
                    نمایش: c.impressions,
                    'CTR (%)': c.ctr,
                    جایگاه: c.position,
                }))
            ),
            'کشورها'
        );
    }

    XLSX.writeFile(wb, `gsc_report_${new Date().toISOString().slice(0, 10)}.xlsx`);
};

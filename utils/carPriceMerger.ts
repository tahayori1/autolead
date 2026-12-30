import type { ScrapedCarPrice } from '../types';

const KNOWN_LIVE_RIAL_SOURCES = new Set([
    'خودرو۴۵',
    'همراه مکانیک',
    'ایران جیب',
    'کارنامه',
    'car.ir',
    'z4car',
    'پدال',
    'باما',
]);

export const faToEnDigits = (input: string): string =>
    String(input || '')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export const normalizePersianText = (input: string): string =>
    faToEnDigits(input)
        .toLowerCase()
        .replace(/ي/g, 'ی')
        .replace(/ى/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/ؤ/g, 'و')
        .replace(/إ|أ|آ/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/[\u064b-\u065f\u0670\u0640]/g, '') // diacritics & tatweel
        .replace(/\u200c|\u200f|\u200e/g, ' ')
        .replace(/[()[\]{}«»،,؛;:|/\\–—_]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

export const parseTomanFromText = (text?: string): number => {
    if (!text) return 0;
    const norm = faToEnDigits(text).replace(/٬|,/g, '');
    const match = norm.match(/(\d{7,13})/);
    if (!match) return 0;
    const num = Number(match[1]);
    return Number.isFinite(num) && num >= 50_000_000 && num <= 300_000_000_000 ? Math.round(num) : 0;
};

/**
 * Normalizes any ScrapedCarPrice row into Toman.
 * Our 8 live scraped sources store real Rials (toman * 10) in `price_rial`
 * and exact Toman in `price_text`. Legacy API rows sometimes store Toman in `price_rial`.
 */
export const getPriceInToman = (price: ScrapedCarPrice): number => {
    if (!price) return 0;
    const text = String(price.price_text || '');
    if (text.includes('تومان')) {
        const parsed = parseTomanFromText(text);
        if (parsed > 0) return parsed;
    }
    const raw = Number(price.price_rial || 0);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    // Explicit Rial label in text
    if (text.includes('ریال')) {
        return Math.round(raw / 10);
    }
    // MySQL car_price table stores Toman directly with numeric-only price_text matching price_rial
    // (e.g. price_text: "3750000000", price_rial: 3750000000 => 3.75 billion Toman)
    const numericOnlyText = faToEnDigits(text).replace(/[^\d]/g, '');
    if (numericOnlyText && Number(numericOnlyText) === Math.round(raw)) {
        return raw >= 150_000_000_000 ? Math.round(raw / 10) : Math.round(raw);
    }
    // Live scraped Rial sources store toman * 10 (cars > 2B Toman => > 20B Rial)
    if (KNOWN_LIVE_RIAL_SOURCES.has(price.source_name) && raw >= 15_000_000_000) {
        return Math.round(raw / 10);
    }
    if (raw >= 150_000_000_000) return Math.round(raw / 10);
    return Math.round(raw);
};

/**
 * Rejects obvious scraper artifacts (e.g. Pedal imported table model-year parsed as 2,024,000,000).
 */
const isYearArtifactPrice = (p: ScrapedCarPrice, toman: number): boolean => {
    if (p.source_name === 'پدال' && p.status === 'کارخانه') {
        if (toman % 1_000_000 === 0) {
            const millions = toman / 1_000_000;
            if ((millions >= 2015 && millions <= 2028) || (millions >= 1390 && millions <= 1407)) {
                return true;
            }
        }
    }
    return false;
};

export const formatTomanCompact = (toman: number): string => {
    if (!toman || !Number.isFinite(toman)) return '-';
    const abs = Math.abs(toman);
    if (abs >= 1_000_000_000) {
        const b = toman / 1_000_000_000;
        const formatted = b >= 10 ? b.toFixed(1) : b.toFixed(2);
        return `${formatted
            .replace(/\.0+$/, '')
            .replace(/(\.\d)0$/, '$1')
            .replace('.', '٫')} میلیارد`;
    }
    if (abs >= 1_000_000) {
        return `${Math.round(toman / 1_000_000).toLocaleString('fa-IR')} میلیون`;
    }
    return toman.toLocaleString('fa-IR');
};

export const formatTomanFull = (toman: number): string => {
    if (!toman || !Number.isFinite(toman)) return '-';
    return `${Math.round(toman).toLocaleString('fa-IR')} تومان`;
};

const BRAND_GROUPS: Array<{ brand: string; test: (norm: string) => boolean }> = [
    { brand: 'کی‌ام‌سی', test: (n) => /\bkmc\b/.test(n) || /کی\s*ام\s*سی/.test(n) || (/کرمان\s*موتور/.test(n) && /\b(?:j7|t8|t9|k7|x5|a5|sr3|sr6|ej7|eagle)\b|ایگل/.test(n)) },
    { brand: 'جک', test: (n) => /\bjac\b/.test(n) || /(?:^|\s)جک(?:\s|$)/.test(n) },
    { brand: 'بک', test: (n) => /\bbac\b/.test(n) || /(?:^|\s)بک(?:\s|$)/.test(n) || /بی\s*ای\s*سی/.test(n) },
    { brand: 'پژو', test: (n) => /\bpeugeot\b/.test(n) || /پژو/.test(n) },
    { brand: 'ایران‌خودرو', test: (n) => /دنا|تارا|سورن|سمند|رانا|اریسان/.test(n) || /ری\s*را/.test(n) },
    { brand: 'سایپا', test: (n) => /شاهین|کوییک|ساینا|اطلس|سهند|پراید|تیبا|چانگان/.test(n) },
    { brand: 'بهمن‌موتور', test: (n) => /دیگنیتی|فیدلیتی|ریسپکت/.test(n) },
    { brand: 'فونیکس', test: (n) => /فونیکس|تیگو|اریزو|اف\s*ایکس|\bfx\b/.test(n) },
    { brand: 'ام‌وی‌ام', test: (n) => /\bmvm\b/.test(n) || /ام\s*وی\s*ام/.test(n) },
    { brand: 'اکستریم', test: (n) => /اکستریم|xtrim/.test(n) },
    { brand: 'لاماری', test: (n) => /لاماری|لاماکو|lamari/.test(n) },
    { brand: 'هایما', test: (n) => /هایما|haima/.test(n) },
    { brand: 'لوکانو', test: (n) => /لوکانو|lucano/.test(n) },
    { brand: 'تویوتا', test: (n) => /تویوتا|toyota/.test(n) },
    { brand: 'هیوندای', test: (n) => /هیوندای|hyundai/.test(n) },
    { brand: 'کیا', test: (n) => /\bkia\b/.test(n) || /(?:^|\s)کیا(?:\s|$)/.test(n) },
    { brand: 'نیسان', test: (n) => /نیسان|nissan/.test(n) },
    { brand: 'بی‌وای‌دی', test: (n) => /بی\s*وای\s*دی|\bbyd\b/.test(n) },
    { brand: 'ام‌جی', test: (n) => /ام\s*جی|\bmg\b/.test(n) },
    { brand: 'مزدا', test: (n) => /مزدا|mazda/.test(n) },
    { brand: 'هوندا', test: (n) => /هوندا|honda/.test(n) },
    { brand: 'میتسوبیشی', test: (n) => /میتسوبیشی|mitsubishi/.test(n) },
    { brand: 'سوزوکی', test: (n) => /سوزوکی|suzuki/.test(n) },
    { brand: 'بی‌ام‌و', test: (n) => /بی\s*ام\s*و|\bbmw\b/.test(n) },
    { brand: 'آئودی', test: (n) => /ائودی|audi/.test(n) },
    { brand: 'فولکس', test: (n) => /فولکس|volkswagen/.test(n) },
    { brand: 'اشکودا', test: (n) => /اشکودا|skoda/.test(n) },
    { brand: 'بنز', test: (n) => /مرسدس/.test(n) || /(?:^|\s)بنز(?:\s|$)/.test(n) },
    { brand: 'رنو', test: (n) => /رنو|renault/.test(n) },
    { brand: 'بایک', test: (n) => /بایک|baic/.test(n) },
    { brand: 'بیجینگ', test: (n) => /بیجینگ|beijing/.test(n) },
    { brand: 'اپل', test: (n) => /(?:^|\s)اپل(?:\s|$)/.test(n) || /\bopel\b/.test(n) },
    { brand: 'تانک', test: (n) => /تانک|tank/.test(n) },
    { brand: 'هاوال', test: (n) => /هاوال|haval/.test(n) },
    { brand: 'گک', test: (n) => /(?:^|\s)گک(?:\s|$)/.test(n) || /\bgac\b/.test(n) },
    { brand: 'جیلی', test: (n) => /جیلی|geely/.test(n) },
    { brand: 'چری', test: (n) => /چری|chery/.test(n) },
    { brand: 'تیگارد', test: (n) => /تیگارد|tigard/.test(n) },
    { brand: 'لکسوس', test: (n) => /لکسوس|lexus/.test(n) },
    { brand: 'آواتر', test: (n) => /اواتر|avatr/.test(n) },
    { brand: 'ایسوزو', test: (n) => /ایسوزو|isuzu/.test(n) },
    { brand: 'هونگچی', test: (n) => /هونگچی|hongqi/.test(n) },
];

export const PRIORITY_BRAND_ORDER = [
    'کی‌ام‌سی',
    'جک',
    'ایران‌خودرو',
    'سایپا',
    'هیوندای',
] as const;

export const getBrandPriorityRank = (brand: string): number => {
    const norm = normalizePersianText(brand);
    if (norm === 'کی ام سی' || norm === 'kmc' || brand === 'کی‌ام‌سی') return 0;
    if (norm === 'جک' || norm === 'jac' || brand === 'جک') return 1;
    if (norm === 'ایران خودرو' || norm === 'ikco' || brand === 'ایران‌خودرو') return 2;
    if (norm === 'سایپا' || norm === 'saipa' || brand === 'سایپا') return 3;
    if (norm === 'هیوندای' || norm === 'hyundai' || brand === 'هیوندای') return 4;
    return 999;
};

export const compareBrands = (a: string, b: string): number => {
    const ra = getBrandPriorityRank(a);
    const rb = getBrandPriorityRank(b);
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b, 'fa-IR');
};

export const detectCarBrand = (rawName: string): string => {
    const norm = normalizePersianText(rawName);
    for (const entry of BRAND_GROUPS) {
        if (entry.test(norm)) return entry.brand;
    }
    return rawName.trim().split(/\s+/)[0] || 'سایر';
};

export interface ExtractedModelParts {
    year: string | null;
    canonicalKey: string;
    canonicalFamilyKey: string;
    displayName: string;
    brand: string;
    searchTokens: string;
}

const STOP_TOKEN_SET = new Set([
    'مدل',
    'اپشن',
    'استاندارد',
    'با',
    'و',
    'در',
    'تیپ',
    'ساده',
    'مونتاژ',
    'معمولی',
    'رینگ',
    'فولادی',
    'الومینیومی',
    'المینیومی',
    'فرمان',
    'هیدرولیک',
    'برقی',
    'ارتقا',
    'یافته',
    'فول',
    'تک',
    'رنگ',
    'دو',
    'لیتر',
    'سرعته',
    'بنزینی',
    'مولتی',
    'مدیا',
    'سایپا',
    'پارس',
    'بهمن',
    'موتور',
    'ایران',
    'خودرو',
    'مدیران',
    'گروه',
    'کرمان',
    'دانگ',
    'فنگ',
    'دونگ',
    'چری',
    'صفر',
    'قیمت',
    'مجهز',
    'به',
    'چشم',
    'خدا',
    'گانه',
    '85',
    'ie',
    'cvt',
    'at',
    'mt',
]);

// Remove redundant "اتومات" on models that are ALWAYS automatic (so "کی ام سی J7 اتوماتیک" merges with "کی ام سی J7"!)
const ALWAYS_AUTO_PATTERN = /\b(?:j7|t9|k7|x5|a5|sr3|sr6|ej7|fx)\b|دیگنیتی|فیدلیتی|ریسپکت|لاماری|هایما|لوکانو|اکستریم|تیگو7|تیگو8|اریزو6|اریزو8|تارا v4|تارا v2|دنا.*اتومات/;

const extractYear = (norm: string): { year: string | null; stripped: string } => {
    const modelYearMatch = norm.match(/(?:^|\s)مدل\s*(13[89]\d|140[0-9]|20[12][0-9])(?=\s|$)/);
    if (modelYearMatch) {
        return {
            year: modelYearMatch[1],
            stripped: norm.replace(modelYearMatch[0], ' ').replace(/\s+/g, ' ').trim(),
        };
    }
    const years = Array.from(norm.matchAll(/(?:^|\s)(13[89]\d|140[0-9]|20[12][0-9])(?=\s|$)/g));
    if (years.length > 0) {
        const last = years[years.length - 1];
        const idx = (last.index ?? 0) + (last[0].startsWith(' ') ? 1 : 0);
        const yr = last[1];
        return {
            year: yr,
            stripped: (norm.slice(0, idx) + ' ' + norm.slice(idx + yr.length))
                .replace(/\s+/g, ' ')
                .trim(),
        };
    }
    return { year: null, stripped: norm };
};

const normalizeAliases = (raw: string): string => {
    const rawNoParen = faToEnDigits(raw)
        .toLowerCase()
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/إ|أ|آ/g, 'ا')
        .replace(/\([^)]{1,28}\)/g, ' ');

    let s = normalizePersianText(rawNoParen);

    // Compound brand/model replacements (Persian-boundary safe!)
    s = s
        .replace(/کرمان\s*موتور\s+(?=(?:j7|t8|t9|k7|x5|a5|sr3|sr6|ej7|ایگل|eagle))/g, 'kmc ')
        .replace(/کرمان\s*موتور\s+(?=(?:s5|s3|j4|j5|j3))/g, 'جک ')
        .replace(/کی\s*ام\s*سی/g, 'kmc')
        .replace(/بی\s*وای\s*دی/g, 'byd')
        .replace(/ام\s*وی\s*ام/g, 'mvm')
        .replace(/ام\s*جی/g, 'mg')
        .replace(/بی\s*ام\s*و/g, 'bmw')
        .replace(/بی\s*ای\s*سی/g, 'bac')
        .replace(/ای\s*ام\s*جی/g, 'amg')
        .replace(/اوکتاویا/g, 'اکتاویا')
        .replace(/پرومکس/g, 'پرو مکس')
        .replace(/پرو\s*مکس/g, 'پرومکس')
        .replace(/نیوفیس/g, 'نیوفیس')
        .replace(/نیو\s*فیس/g, 'نیوفیس')
        .replace(/دنده\s*ای/g, 'دنده')
        .replace(/اتوماتیک/g, 'اتومات')
        .replace(/\bautomatic\b/g, 'اتومات')
        .replace(/\bmanual\b/g, 'دنده')
        .replace(/سقف\s*شیشه\s*ای/g, 'پانوراما')
        .replace(/سقف\s*شیشه/g, 'پانوراما')
        .replace(/(?:^|\s)پانا(?=\s|$)/g, ' پانوراما ')
        .replace(/سقف\s*فلزی/g, 'سقففلز')
        .replace(/سقف\s*فلز/g, 'سقففلز')
        .replace(/(?:پنج|پنچ|5)\s*نفره/g, '5نفره')
        .replace(/(?:هفت|7)\s*نفره/g, '7نفره')
        .replace(/دو\s*دیفرانسیل/g, 'awd')
        .replace(/دوگانه\s*سوز/g, 'دوگانه')
        .replace(/جی\s*تی/g, 'gt')
        .replace(/اس\s*دی/g, 'sd')
        .replace(/207\s*i\b/g, '207')
        .replace(/tu5p/g, 'tu5')
        .replace(/x3\s*pro/g, 'x3pro')
        .replace(/x55\s*pro/g, 'x55pro')
        .replace(/x22\s*pro/g, 'x22pro')
        .replace(/x33\s*(?:cross|کراس)/g, 'x33cross')
        .replace(/تیگو\s*7/g, 'تیگو7')
        .replace(/تیگو\s*8/g, 'تیگو8')
        .replace(/اریزو\s*5/g, 'اریزو5')
        .replace(/اریزو\s*6/g, 'اریزو6')
        .replace(/اریزو\s*8/g, 'اریزو8')
        .replace(/ری\s*را/g, 'ریرا')
        .replace(/e\s*پلاس/g, 'eplus')
        .replace(/e\+/g, 'eplus')
        .replace(/هیبرید/g, 'هیبرید')
        .replace(/(?:^|\s)برقی(?=\s|$)|\bev\b/g, ' ev ')
        .replace(/جی\s*7/g, 'j7')
        .replace(/تی\s*8/g, 't8')
        .replace(/تی\s*9/g, 't9')
        .replace(/کی\s*7/g, 'k7')
        .replace(/ایکس\s*5/g, 'x5')
        .replace(/ای\s*5/g, 'a5')
        .replace(/اس\s*5/g, 's5')
        .replace(/اس\s*3/g, 's3')
        .replace(/جی\s*4/g, 'j4')
        .replace(/جی\s*5/g, 'j5')
        .replace(/ال\s*7/g, 'l7')
        .replace(/ال\s*8/g, 'l8')
        .replace(/ای\s*جی\s*7/g, 'ej7')
        .replace(/جی\s*اکس\s*ار/g, 'gxr')
        .replace(/اف\s*ایکس/g, 'fx')
        .replace(/\b\d\.\d\b/g, ' ')
        .replace(/\b\d\s*سرعته\b/g, ' ');

    // Remove redundant "فونیکس" before Tiggo/Arrizo so "فونیکس تیگو 8 پرومکس" == "تیگو 8 پرومکس"
    s = s.replace(/فونیکس\s+(?=(?:تیگو7|تیگو8|اریزو6|اریزو8))/g, '');
    // Collapse repeated adjacent tokens like "mg mg 5" -> "mg 5"
    s = s.replace(/\b(\w+)\s+\1\b/g, '$1');

    // Note: "پژو 207 سقف شیشه" vs "پژو 207 پانوراما" already normalized above.
    // On models that are ALWAYS automatic, remove "اتومات" token so they merge cleanly.
    if (ALWAYS_AUTO_PATTERN.test(s) && !/دنده/.test(s)) {
        s = s.replace(/(?:^|\s)اتومات(?=\s|$)/g, ' ');
    }

    // Handle "تیگو 8 پرو eplus" == "تیگو 8 پرو هیبرید"
    if (/تیگو[78].*پرو.*(?:هیبرید|eplus)/.test(s)) {
        s = s.replace(/eplus/g, 'هیبرید');
    }

    return s.replace(/\s+/g, ' ').trim();
};

export const extractModelParts = (rawName: string): ExtractedModelParts => {
    const brand = detectCarBrand(rawName);
    const cleaned = normalizeAliases(rawName);
    const { year, stripped } = extractYear(cleaned);

    const rawTokens = stripped
        .split(' ')
        .map((t) => t.trim())
        .filter((t) => {
            if (!t || t === '-') return false;
            if (STOP_TOKEN_SET.has(t)) return false;
            if (/^پارس$/.test(t) && stripped.includes('خودرو')) return false;
            return true;
        });

    // Preserve unique tokens sorted so word order differences merge identically
    const dedupedTokens = Array.from(new Set(rawTokens)).sort((a, b) =>
        a.localeCompare(b, 'fa')
    );

    const canonicalFamilyKey = dedupedTokens.join(' ').trim() || normalizePersianText(rawName);
    const canonicalKey = year ? `${canonicalFamilyKey}__${year}` : canonicalFamilyKey;

    // Clean display name (keep natural Persian reading order!)
    const displayName = rawName
        .replace(/\(.*?\)/g, (m) => (m.length > 16 ? '' : m))
        .replace(/آپشن\s*استاندارد/g, '')
        .replace(/رینگ\s*(?:فولادی|آلومینیومی)|فرمان\s*(?:هیدرولیک|برقی)|با\s*مولتی‌?مدیا/g, '')
        .replace(/\s*[-–_/]?\s*(?:مدل\s*)?(?:13[89]\d|140[0-9]|20[12][0-9])\s*$/i, '')
        .replace(/\s*[-–_/]?\s*(?:مدل\s*)?(?:۱۳[۸۹]\d|۱۴۰[۰-۹]|۲۰[۱۲][۰-۹])\s*$/i, '')
        .replace(/(?:\s+(?:مدل|با|و|در|از))+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    const searchTokens = normalizePersianText(
        `${rawName} ${brand} ${canonicalFamilyKey} ${year || ''} ${rawName
            .replace(/کی\s*ام\s*سی/g, 'kmc کی ام سی')
            .replace(/کرمان\s*موتور/g, 'kmc jac کرمان موتور')
            .replace(/جک/g, 'jac جک')
            .replace(/بک/g, 'bac بک')
            .replace(/ام\s*وی\s*ام/g, 'mvm ام وی ام')
            .replace(/ام\s*جی/g, 'mg ام جی')
            .replace(/بی\s*وای\s*دی/g, 'byd بی وای دی')}`
    );

    return {
        year,
        canonicalKey,
        canonicalFamilyKey,
        displayName: displayName || rawName.trim(),
        brand,
        searchTokens,
    };
};

export interface MergedSourceQuote {
    sourceName: string;
    rawModelName: string;
    year: string | null;
    priceToman: number;
    status: string;
    capturedAt: string;
    priceObj: ScrapedCarPrice;
}

export interface MergedCarYearBucket {
    yearKey: string; // "1405", "1404", "روز" (when unspecified)
    quotes: MergedSourceQuote[];
    sourceCount: number;
    minToman: number;
    maxToman: number;
    avgToman: number;
    medianToman: number;
}

export interface MergedCarGroup {
    id: string;
    displayName: string;
    brand: string;
    canonicalFamilyKey: string;
    divarQuery: string;
    searchTokens: string;
    allQuotes: MergedSourceQuote[];
    sources: string[];
    sourceCount: number;
    rawVariantCount: number;
    years: string[];
    yearBuckets: Record<string, MergedCarYearBucket>;
    minToman: number;
    maxToman: number;
    avgToman: number;
    medianToman: number;
    latestCapturedAt: string;
}

const calcMedian = (values: number[]): number => {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
        ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
        : sorted[mid];
};

/**
 * Generates a concise, high-recall Divar search phrase for any car model.
 */
export const buildDivarQuery = (displayName: string): string => {
    return displayName
        .replace(/\(.*?\)/g, ' ')
        .replace(/آپشن\s*استاندارد|رینگ\s*(?:فولادی|آلومینیومی)|فرمان\s*(?:هیدرولیک|برقی)|با\s*مولتی‌?مدیا|تک\s*رنگ|دو\s*رنگ|ساده|مونتاژ|تیپ\s*\d+|ارتقا\s*یافته|مجهز\s*به\s*چشم\s*خدا/g, ' ')
        .replace(/\b\d\.\d\s*لیتر\b/g, ' ')
        .replace(/\b\d\s*سرعته\b/g, ' ')
        .replace(/دنده‌ای|دنده‌اي|دنده ای/g, '')
        .replace(/\s+مدل\s+(?:13|14|20)\d{2}/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .split(' ')
        .slice(0, 4)
        .join(' ');
};

const chooseBestDisplayName = (candidates: string[]): string => {
    if (candidates.length === 0) return '';
    const scored = candidates.map((name) => {
        const clean = name.trim();
        let score = 0;
        if (clean.length >= 6 && clean.length <= 34) score += 10;
        else if (clean.length > 48) score -= 8;
        if (!clean.includes('(')) score += 3;
        if (!clean.includes('آپشن')) score += 2;
        if (!clean.includes('کرمان موتور')) score += 1;
        if (clean.includes('کی ام سی') || clean.includes('کی‌ام‌سی')) score += 2;
        if (/[A-Za-z0-9]/.test(clean)) score += 1;
        return { clean, score };
    });
    scored.sort((a, b) => b.score - a.score || a.clean.length - b.clean.length);
    return scored[0].clean;
};

const computeBucketStats = (yearKey: string, quotes: MergedSourceQuote[]): MergedCarYearBucket => {
    const bySource = new Map<string, MergedSourceQuote>();
    for (const q of quotes) {
        const existing = bySource.get(q.sourceName);
        if (!existing || q.capturedAt >= existing.capturedAt) {
            bySource.set(q.sourceName, q);
        }
    }
    const vals = Array.from(bySource.values())
        .map((q) => q.priceToman)
        .filter((v) => v > 0);
    return {
        yearKey,
        quotes: quotes.sort((a, b) => a.priceToman - b.priceToman),
        sourceCount: bySource.size,
        minToman: vals.length ? Math.min(...vals) : 0,
        maxToman: vals.length ? Math.max(...vals) : 0,
        avgToman: vals.length ? Math.round(vals.reduce((s, v) => s + v, 0) / vals.length) : 0,
        medianToman: calcMedian(vals),
    };
};

export const mergeSimilarCarPrices = (prices: ScrapedCarPrice[]): MergedCarGroup[] => {
    const groups = new Map<
        string,
        {
            brand: string;
            names: string[];
            tokens: Set<string>;
            quotes: MergedSourceQuote[];
            latestCapturedAt: string;
        }
    >();

    for (const p of prices) {
        if (!p || !p.model_name) continue;
        const toman = getPriceInToman(p);
        if (toman < 150_000_000 || toman > 300_000_000_000) continue;
        if (isYearArtifactPrice(p, toman)) continue;

        const parts = extractModelParts(p.model_name);
        const key = parts.canonicalFamilyKey;
        if (!key) continue;

        const existing = groups.get(key) || {
            brand: parts.brand,
            names: [],
            tokens: new Set<string>(),
            quotes: [],
            latestCapturedAt: '',
        };
        existing.names.push(parts.displayName);
        existing.tokens.add(parts.searchTokens);
        existing.quotes.push({
            sourceName: p.source_name,
            rawModelName: p.model_name,
            year: parts.year,
            priceToman: toman,
            status: p.status || 'بازار',
            capturedAt: p.captured_at || '',
            priceObj: p,
        });
        if ((p.captured_at || '') > existing.latestCapturedAt) {
            existing.latestCapturedAt = p.captured_at || '';
        }
        groups.set(key, existing);
    }

    const result: MergedCarGroup[] = [];

    for (const [familyKey, data] of groups.entries()) {
        const dedupedQuotes: MergedSourceQuote[] = [];
        const seen = new Set<string>();
        for (const q of data.quotes) {
            const dk = `${q.sourceName}__${q.year || 'na'}__${q.rawModelName}`;
            if (seen.has(dk)) continue;
            seen.add(dk);
            dedupedQuotes.push(q);
        }

        const displayName = chooseBestDisplayName(data.names);
        const yearGroups = new Map<string, MergedSourceQuote[]>();
        for (const q of dedupedQuotes) {
            const yk = q.year || 'روز';
            const list = yearGroups.get(yk) || [];
            list.push(q);
            yearGroups.set(yk, list);
        }

        const yearBuckets: Record<string, MergedCarYearBucket> = {};
        for (const [yk, list] of yearGroups.entries()) {
            yearBuckets[yk] = computeBucketStats(yk, list);
        }

        const years = Object.keys(yearBuckets).sort((a, b) => {
            if (a === 'روز') return 1;
            if (b === 'روز') return -1;
            return b.localeCompare(a);
        });

        const uniqueSources = Array.from(new Set(dedupedQuotes.map((q) => q.sourceName)));
        const marketQuotes = dedupedQuotes.filter((q) => q.status !== 'کارخانه');
        const statsSource = marketQuotes.length > 0 ? marketQuotes : dedupedQuotes;
        const validValues = statsSource.map((q) => q.priceToman).filter((v) => v > 0);
        const rawMed = calcMedian(validValues);
        const cleanValues =
            validValues.length >= 4 && rawMed > 0
                ? validValues.filter((v) => v >= rawMed * 0.45 && v <= rawMed * 2.2)
                : validValues;
        const statsVals = cleanValues.length > 0 ? cleanValues : validValues;

        result.push({
            id: familyKey,
            displayName,
            brand: data.brand,
            canonicalFamilyKey: familyKey,
            divarQuery: buildDivarQuery(displayName),
            searchTokens: Array.from(data.tokens).join(' '),
            allQuotes: dedupedQuotes.sort((a, b) => a.priceToman - b.priceToman),
            sources: uniqueSources,
            sourceCount: uniqueSources.length,
            rawVariantCount: dedupedQuotes.length,
            years,
            yearBuckets,
            minToman: statsVals.length ? Math.min(...statsVals) : 0,
            maxToman: statsVals.length ? Math.max(...statsVals) : 0,
            avgToman: statsVals.length
                ? Math.round(statsVals.reduce((s, v) => s + v, 0) / statsVals.length)
                : 0,
            medianToman: calcMedian(statsVals),
            latestCapturedAt: data.latestCapturedAt,
        });
    }

    result.sort((a, b) => {
        const ra = getBrandPriorityRank(a.brand);
        const rb = getBrandPriorityRank(b.brand);
        if (ra !== rb) return ra - rb;
        return (
            b.sourceCount - a.sourceCount ||
            b.rawVariantCount - a.rawVariantCount ||
            a.displayName.localeCompare(b.displayName, 'fa-IR')
        );
    });

    return result;
};

export const filterMergedCars = (
    groups: MergedCarGroup[],
    query: string,
    brandFilter = 'all',
    minSources = 1
): MergedCarGroup[] => {
    const normQ = normalizePersianText(query);
    const terms = normQ ? normQ.split(' ').filter(Boolean) : [];

    return groups.filter((g) => {
        if (brandFilter !== 'all' && g.brand !== brandFilter) return false;
        if (g.sourceCount < minSources) return false;
        if (terms.length === 0) return true;
        return terms.every((term) => g.searchTokens.includes(term));
    });
};

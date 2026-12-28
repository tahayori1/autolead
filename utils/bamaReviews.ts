import {
    BAMA_CAR_REVIEWS,
    BAMA_SYNC_SNAPSHOT_DATE,
    type BamaBrandGroup,
    type BamaCarReviewRecord,
    type BamaVehicleCategory,
} from '../data/bamaReviewsCatalog';
import type { Car } from '../types';
import { parseJsonResponse } from './safeJson';
import { syncSingleItemToMysql } from '../services/mysqlAppStoreClient';

const BAMA_LIVE_OVERRIDES_KEY = 'autolead_bama_live_overrides_v1';
const BAMA_LAST_SYNC_KEY = 'autolead_bama_last_sync_meta_v1';

export interface BamaSyncMeta {
    lastSyncedAt: string;
    refreshedCount: number;
    snapshotDate: string;
}

const normalizeText = (value?: string | null): string =>
    String(value || '')
        .toLowerCase()
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/\u200c/g, ' ')
        .replace(/[^\w\u0600-\u06FF+.-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const compactText = (value?: string | null): string =>
    normalizeText(value).replace(/[\s.-]+/g, '');

const tokenize = (value?: string | null): string[] =>
    normalizeText(value)
        .split(' ')
        .filter((t) => t.length >= 2);

const BRAND_HINT_MAP: Array<{ group: BamaBrandGroup; keywords: string[] }> = [
    { group: 'KMC', keywords: ['kmc', 'کی ام سی', 'کرمان موتور', 'kerman'] },
    { group: 'JAC', keywords: ['jac', 'جک'] },
    {
        group: 'SAIPA',
        keywords: [
            'saipa',
            'سایپا',
            'شاهین',
            'shahin',
            'کوییک',
            'quick',
            'ساینا',
            'saina',
            'اطلس',
            'atlas',
            'سهند',
            'sahand',
            'آریا',
            'arya',
            'پراید',
            'pride',
            'تیبا',
            'tiba',
            'زامیاد',
            'zamyad',
            'پارس نوآ',
            'پارس نوا',
            'parsnoa',
            'چانگان',
            'changan',
            'زوتی',
            'zotye',
        ],
    },
    {
        group: 'IKCO',
        keywords: [
            'ikco',
            'ایران خودرو',
            'تارا',
            'tara',
            'دنا',
            'dena',
            'رانا',
            'runna',
            'ری را',
            'ریرا',
            'reera',
            'سمند',
            'سورن',
            'samand',
            'پژو',
            'peugeot',
            'آریسان',
            'arisun',
            'هایما',
            'haima',
        ],
    },
    {
        group: 'BAHMAN',
        keywords: [
            'bahman',
            'بهمن',
            'دیگنیتی',
            'دایگنیتی',
            'dignity',
            'فیدلیتی',
            'fidelity',
            'ریسپکت',
            'respect',
            'کاپرا',
            'capra',
            'کارا',
            'cara',
        ],
    },
];

const detectBrandGroup = (car: Pick<Car, 'name' | 'brand'>): BamaBrandGroup | null => {
    const combined = normalizeText(`${car.brand || ''} ${car.name || ''}`);
    if (!combined) return null;
    for (const entry of BRAND_HINT_MAP) {
        if (entry.keywords.some((kw) => combined.includes(normalizeText(kw)))) {
            return entry.group;
        }
    }
    return null;
};

export const getBrandGroupPersianLabel = (group: BamaBrandGroup): string => {
    switch (group) {
        case 'SAIPA':
            return 'سایپا';
        case 'IKCO':
            return 'ایران خودرو';
        case 'BAHMAN':
            return 'بهمن موتور';
        case 'KMC':
            return 'KMC';
        case 'JAC':
            return 'JAC';
        case 'BAMA':
        default:
            return 'باما (وارداتی / بازار)';
    }
};

export const getCategoryPersianLabel = (category: BamaVehicleCategory): string =>
    category === 'imported' ? 'وارداتی / مونتاژ خاص' : 'تولیدی / داخلی';

export const loadBamaLiveOverrides = (): Record<string, BamaCarReviewRecord> => {
    try {
        const raw = localStorage.getItem(BAMA_LIVE_OVERRIDES_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};

export const saveBamaLiveOverride = (record: BamaCarReviewRecord): void => {
    try {
        const current = loadBamaLiveOverrides();
        current[record.slug] = record;
        localStorage.setItem(BAMA_LIVE_OVERRIDES_KEY, JSON.stringify(current));
        syncSingleItemToMysql('car_bama_reviews', record);
        const meta: BamaSyncMeta = {
            lastSyncedAt: new Date().toISOString(),
            refreshedCount: Object.keys(current).length,
            snapshotDate: BAMA_SYNC_SNAPSHOT_DATE,
        };
        localStorage.setItem(BAMA_LAST_SYNC_KEY, JSON.stringify(meta));
    } catch {
        // Ignore storage quota errors
    }
};

export const getBamaSyncMeta = (): BamaSyncMeta => {
    try {
        const raw = localStorage.getItem(BAMA_LAST_SYNC_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                return {
                    lastSyncedAt: String(parsed.lastSyncedAt || BAMA_SYNC_SNAPSHOT_DATE),
                    refreshedCount: Number(parsed.refreshedCount || 0),
                    snapshotDate: BAMA_SYNC_SNAPSHOT_DATE,
                };
            }
        }
    } catch {
        // ignore
    }
    return {
        lastSyncedAt: BAMA_SYNC_SNAPSHOT_DATE,
        refreshedCount: 0,
        snapshotDate: BAMA_SYNC_SNAPSHOT_DATE,
    };
};

export const getAllBamaCarReviews = (): BamaCarReviewRecord[] => {
    const overrides = loadBamaLiveOverrides();
    if (Object.keys(overrides).length === 0) return BAMA_CAR_REVIEWS;
    return BAMA_CAR_REVIEWS.map((item) => overrides[item.slug] || item);
};

export const mapImagesToCarSlots = (images: string[]) => ({
    main_image_url: images[0] || '',
    front_image_url: images[1] || '',
    side_image_url: images[2] || '',
    rear_image_url: images[3] || '',
    dashboard_image_url: images[4] || '',
    interior_image_1_url: images[5] || '',
    interior_image_2_url: images[6] || '',
});

/**
 * Matches an AutoLead Car against the Bama car reviews dataset using exact,
 * alias, brand-alignment, and token-overlap scoring (avoids generic 2-char false matches).
 */
export const findBamaReviewForCar = (
    car: Pick<Car, 'name' | 'brand'> | null | undefined,
    options?: { excludeGroups?: BamaBrandGroup[]; onlyGroups?: BamaBrandGroup[] }
): BamaCarReviewRecord | null => {
    if (!car) return null;

    const normName = normalizeText(car.name);
    const compName = compactText(car.name);
    const normBrand = normalizeText(car.brand);
    const combinedNorm = `${normBrand} ${normName}`.trim();
    const combinedComp = compactText(combinedNorm);
    const carTokens = new Set(tokenize(combinedNorm));

    if (!compName && !normBrand) return null;

    const detectedGroup = detectBrandGroup(car);
    const allRecords = getAllBamaCarReviews();

    let bestRecord: BamaCarReviewRecord | null = null;
    let bestScore = 0;

    for (const rec of allRecords) {
        if (options?.excludeGroups?.includes(rec.brandGroup)) continue;
        if (options?.onlyGroups && !options.onlyGroups.includes(rec.brandGroup)) continue;

        const recFullComp = compactText(rec.fullName);
        const recBrandModelComp = compactText(`${rec.brandFa} ${rec.modelFa}`);

        let score = 0;

        // 1. Exact full name match
        if (compName === recFullComp || combinedComp === recFullComp) {
            score = 1200;
        } else if (compName === recBrandModelComp || combinedComp === recBrandModelComp) {
            score = 1050;
        }

        // 2. Alias matching (only meaningful aliases >= 3 chars, or exact boundary for short codes)
        if (score === 0) {
            for (const alias of rec.aliases) {
                const aNorm = normalizeText(alias);
                const aComp = compactText(alias);
                if (aComp.length < 2) continue;

                if (compName === aComp || normName === aNorm) {
                    score = Math.max(score, 950 + Math.min(aComp.length, 40));
                } else if (aComp.length >= 5 && (combinedComp.includes(aComp) || aComp.includes(compName))) {
                    const ratio = Math.min(compName.length, aComp.length) / Math.max(compName.length, aComp.length);
                    if (compName.length >= 4 && ratio >= 0.45) {
                        score = Math.max(score, Math.round(500 + ratio * 220 + Math.min(aComp.length, 30)));
                    }
                } else if (aNorm.length >= 2 && aNorm.length <= 4) {
                    const escaped = aNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    const re = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, 'i');
                    if (re.test(normName) && (!detectedGroup || detectedGroup === rec.brandGroup)) {
                        score = Math.max(score, 420);
                    }
                }
            }
        }

        // 3. Token overlap fallback for cars with extra words (e.g. model year or color)
        if (score < 400 && carTokens.size > 0) {
            const recTokens = tokenize(rec.fullName);
            const matchedTokens = recTokens.filter((t) => carTokens.has(t));
            if (matchedTokens.length >= 2) {
                const ratio = matchedTokens.length / Math.max(recTokens.length, 1);
                if (ratio >= 0.5) {
                    score = Math.max(score, Math.round(350 + ratio * 300 + matchedTokens.length * 25));
                }
            }
        }

        if (score <= 0) continue;

        // 4. Brand group alignment boost / mismatch penalty
        if (detectedGroup) {
            if (detectedGroup === rec.brandGroup) {
                score += 180;
            } else if (
                detectedGroup === 'KMC' ||
                detectedGroup === 'JAC' ||
                rec.brandGroup === 'KMC' ||
                rec.brandGroup === 'JAC'
            ) {
                // Strongly prevent KMC/JAC from colliding with other brands
                score -= 500;
            } else {
                score -= 120;
            }
        }

        // Tie-breaker: prefer newer model (higher researchId) and richer reviews/images
        score += Math.min(rec.images.length, 10) * 1.5;
        score += Math.min(rec.userReviews.length, 5) * 2;
        score += (rec.researchId % 1000) / 10000;

        if (score > bestScore && score >= 420) {
            bestScore = score;
            bestRecord = rec;
        }
    }

    return bestRecord;
};

/**
 * Fetches fresh specs, user comments, scores, pros/cons, and images from bama.ir
 * via the local Express server proxy (/api/bama/refresh-review).
 */
export const refreshBamaReviewLive = async (
    reviewUrl: string,
    existingMeta?: Pick<BamaCarReviewRecord, 'slug' | 'brandKey' | 'brandGroup' | 'category' | 'aliases'>
): Promise<BamaCarReviewRecord> => {
    const endpoint = `/api/bama/refresh-review?url=${encodeURIComponent(reviewUrl)}`;
    const response = await fetch(endpoint, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
    });
    const fresh = await parseJsonResponse<Partial<BamaCarReviewRecord>>(response, 'دریافت اطلاعات باما');
    if (!fresh.fullName || !fresh.researchId) {
        throw new Error('پاسخ دریافتی از باما ناقص است.');
    }

    const base =
        getAllBamaCarReviews().find((r) => r.slug === existingMeta?.slug || r.reviewUrl === reviewUrl) ||
        null;

    const merged: BamaCarReviewRecord = {
        slug: existingMeta?.slug || base?.slug || `bama_${fresh.researchId}`,
        researchId: fresh.researchId,
        brandKey: existingMeta?.brandKey || base?.brandKey || fresh.brandName || 'bama',
        brandGroup: existingMeta?.brandGroup || base?.brandGroup || 'BAMA',
        category: existingMeta?.category || base?.category || 'imported',
        brandFa: fresh.brandFa || base?.brandFa || '',
        modelFa: fresh.modelFa || base?.modelFa || '',
        trimFa: fresh.trimFa || base?.trimFa || '',
        brandName: fresh.brandName || base?.brandName || '',
        modelName: fresh.modelName || base?.modelName || '',
        fullName: fresh.fullName || base?.fullName || '',
        aliases: existingMeta?.aliases || base?.aliases || [fresh.fullName],
        yearRange: fresh.yearRange || base?.yearRange || '',
        reviewUrl: fresh.reviewUrl || reviewUrl,
        priceUrl: fresh.priceUrl || base?.priceUrl || '',
        description: fresh.description || base?.description || '',
        rating: Number(fresh.rating ?? base?.rating ?? 0),
        finalScore: Number(fresh.finalScore ?? base?.finalScore ?? 0),
        scores: fresh.scores || base?.scores || {
            afterSales: 0,
            bodyDesign: 0,
            efficiency: 0,
            capabilities: 0,
            interiorDesign: 0,
        },
        pros: Array.isArray(fresh.pros) && fresh.pros.length ? fresh.pros : base?.pros || [],
        cons: Array.isArray(fresh.cons) && fresh.cons.length ? fresh.cons : base?.cons || [],
        images: Array.isArray(fresh.images) && fresh.images.length ? fresh.images : base?.images || [],
        technical_specs: fresh.technical_specs || base?.technical_specs || '',
        comfort_features: fresh.comfort_features || base?.comfort_features || '',
        videos: Array.isArray(fresh.videos) ? fresh.videos : base?.videos || [],
        commentsCount: Number(fresh.commentsCount ?? base?.commentsCount ?? 0),
        userReviews: Array.isArray(fresh.userReviews) ? fresh.userReviews : base?.userReviews || [],
    };

    saveBamaLiveOverride(merged);
    return merged;
};

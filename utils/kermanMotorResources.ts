import { KERMAN_MOTOR_PRODUCTS, type KermanMotorProduct } from '../data/kermanMotorCatalog';
import {
    findMultiBrandProduct,
    getMultiBrandCatalogProducts,
} from '../data/multiBrandCarCatalog';
import type { Car } from '../types';

const normalizeText = (value?: string | null): string =>
    String(value || '')
        .toLowerCase()
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/\u200c/g, ' ')
        .replace(/[^\w\u0600-\u06FF+]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const compactText = (value?: string | null): string => normalizeText(value).replace(/\s+/g, '');

/**
 * Converts Aparat embed URLs to clean watch URLs so opening in a new tab works properly on all devices.
 */
export const normalizeAparatUrl = (url: string): string => {
    const trimmed = String(url || '').trim();
    const embedMatch = trimmed.match(/aparat\.com\/video\/video\/embed\/videohash\/([a-zA-Z0-9]+)/i);
    if (embedMatch?.[1]) {
        return `https://www.aparat.com/v/${embedMatch[1]}`;
    }
    return trimmed;
};

/**
 * Strict check: returns true if the car appears to be a KMC or JAC product.
 */
export const isKmcOrJacCar = (car: Pick<Car, 'name' | 'brand'> | null | undefined): boolean => {
    if (!car) return false;
    const brand = normalizeText(car.brand);
    const name = normalizeText(car.name);
    const combined = `${brand} ${name}`;

    if (
        brand.includes('kmc') ||
        brand.includes('jac') ||
        brand.includes('کی ام سی') ||
        brand.includes('جک') ||
        brand.includes('کرمان موتور') ||
        brand.includes('kerman')
    ) {
        return true;
    }

    return /\b(kmc|jac)\b/.test(combined) || combined.includes('کی ام سی') || combined.includes('جک ');
};

/**
 * Matches an AutoLead Car record against the official Kerman Motor KMC/JAC catalog.
 * Handles Persian/English variations and prioritizes longer/more specific aliases
 * (e.g. "EJ7 Plus" before "EJ7", "S5 TGDI" / "S5 1500" before "S5").
 */
const kmProductLookupCache = new Map<string, KermanMotorProduct | null>();

export const findKermanMotorProduct = (
    car: Pick<Car, 'name' | 'brand'> | null | undefined
): KermanMotorProduct | null => {
    if (!car) return null;

    const cacheKey = `${String(car.brand || '').trim().toLowerCase()}::${String(car.name || '').trim().toLowerCase()}`;
    if (kmProductLookupCache.has(cacheKey)) {
        return kmProductLookupCache.get(cacheKey) ?? null;
    }

    const remember = (result: KermanMotorProduct | null): KermanMotorProduct | null => {
        if (kmProductLookupCache.size > 600) kmProductLookupCache.clear();
        kmProductLookupCache.set(cacheKey, result);
        return result;
    };

    const normName = normalizeText(car.name);
    const compName = compactText(car.name);
    const normBrand = normalizeText(car.brand);
    const combinedNorm = `${normBrand} ${normName}`.trim();
    const combinedComp = compactText(combinedNorm);

    if (!normName && !normBrand) return null;

    // Only match KMC/JAC or exact unambiguous model names from Kerman Motor
    const matchesBrandHint = isKmcOrJacCar(car);

    // 1. Exact name / compact match
    for (const product of KERMAN_MOTOR_PRODUCTS) {
        const pComp = compactText(product.name);
        const persComp = compactText(product.persianName);
        if (compName === pComp || compName === persComp || combinedComp === pComp) {
            return remember(product);
        }
    }

    // 2. Check longer aliases first so EJ7+ beats EJ7 and S5 1500 beats S5
    const candidates: Array<{ product: KermanMotorProduct; score: number }> = [];

    for (const product of KERMAN_MOTOR_PRODUCTS) {
        const orderedAliases = [...product.aliases, product.name, product.persianName]
            .map((a) => ({ norm: normalizeText(a), comp: compactText(a) }))
            .filter((a) => a.comp.length >= 2)
            .sort((a, b) => b.comp.length - a.comp.length);

        let bestScore = 0;
        for (const alias of orderedAliases) {
            if (normName === alias.norm || compName === alias.comp) {
                bestScore = Math.max(bestScore, 1000 + alias.comp.length);
            } else if (alias.comp.length >= 4 && combinedComp.includes(alias.comp)) {
                bestScore = Math.max(bestScore, 500 + alias.comp.length);
            } else {
                // Token boundary match for short model codes like "t8", "j4", "s5", "a5", "x5", "k7"
                const escaped = alias.norm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const regex = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, 'i');
                if (regex.test(normName) || (matchesBrandHint && regex.test(combinedNorm))) {
                    bestScore = Math.max(bestScore, 300 + alias.comp.length);
                }
            }
        }

        // Boost if brand matches explicitly
        if (bestScore > 0 && matchesBrandHint) {
            if (
                (product.brand === 'KMC' && (normBrand.includes('kmc') || combinedNorm.includes('کی ام سی'))) ||
                (product.brand === 'JAC' && (normBrand.includes('jac') || combinedNorm.includes('جک')))
            ) {
                bestScore += 50;
            }
            candidates.push({ product, score: bestScore });
        } else if (bestScore >= 500) {
            candidates.push({ product, score: bestScore });
        }
    }

    if (candidates.length === 0) return remember(null);
    candidates.sort((a, b) => b.score - a.score);
    return remember(candidates[0].product);
};

/**
 * Enriches an existing Car object with official Kerman Motor specs, features, and images
 * for any field that is currently empty.
 */
export const enrichCarWithKermanMotor = (car: Car, forceOverwrite = false): Car => {
    const km = findKermanMotorProduct(car);
    const multi = km ? null : findMultiBrandProduct(car);
    const official = km || multi;
    if (!official) return car;

    const brandFallback = multi ? multi.brandLabelFa : official.brand;

    const pick = (current: string | null | undefined, fallback: string): string => {
        const cur = (current || '').trim();
        if (forceOverwrite && fallback.trim()) return fallback.trim();
        return cur || fallback.trim();
    };

    return {
        ...car,
        brand: pick(car.brand, brandFallback),
        technical_specs: pick(car.technical_specs, official.technical_specs),
        comfort_features: pick(car.comfort_features, official.comfort_features),
        main_image_url: pick(car.main_image_url, official.main_image_url),
        front_image_url: pick(car.front_image_url, official.front_image_url),
        side_image_url: pick(car.side_image_url, official.side_image_url),
        rear_image_url: pick(car.rear_image_url, official.rear_image_url),
        dashboard_image_url: pick(car.dashboard_image_url, official.dashboard_image_url),
        interior_image_1_url: pick(car.interior_image_1_url, official.interior_image_1_url),
        interior_image_2_url: pick(car.interior_image_2_url, official.interior_image_2_url),
    };
};

/**
 * Merges AutoLead API cars with official Kerman Motor KMC/JAC products and the
 * real Bama-backed Saipa / IKCO / Bahman / Bama catalog so every car displays
 * complete specs, images, and review links.
 */
export const mergeWithOfficialKermanMotorCars = (apiCars: Car[]): Car[] => {
    const enrichedApiCars = apiCars.map((c) => enrichCarWithKermanMotor(c, false));
    const matchedSlugs = new Set<string>();

    for (const car of enrichedApiCars) {
        const km = findKermanMotorProduct(car);
        const m = km || findMultiBrandProduct(car);
        if (m) matchedSlugs.add(m.slug);
    }

    const missingKerman: Car[] = KERMAN_MOTOR_PRODUCTS.filter((p) => !matchedSlugs.has(p.slug)).map(
        (p, idx) => ({
            id: -(1000 + idx),
            name: p.name,
            brand: p.brand,
            technical_specs: p.technical_specs,
            comfort_features: p.comfort_features,
            main_image_url: p.main_image_url,
            front_image_url: p.front_image_url,
            side_image_url: p.side_image_url,
            rear_image_url: p.rear_image_url,
            dashboard_image_url: p.dashboard_image_url,
            interior_image_1_url: p.interior_image_1_url,
            interior_image_2_url: p.interior_image_2_url,
        })
    );

    const multiProducts = getMultiBrandCatalogProducts();
    const missingMulti: Car[] = multiProducts.filter((p) => !matchedSlugs.has(p.slug)).map(
        (p, idx) => ({
            id: -(3000 + idx),
            name: p.name,
            brand: p.brandLabelFa,
            technical_specs: p.technical_specs,
            comfort_features: p.comfort_features,
            main_image_url: p.main_image_url,
            front_image_url: p.front_image_url,
            side_image_url: p.side_image_url,
            rear_image_url: p.rear_image_url,
            dashboard_image_url: p.dashboard_image_url,
            interior_image_1_url: p.interior_image_1_url,
            interior_image_2_url: p.interior_image_2_url,
        })
    );

    return [...enrichedApiCars, ...missingKerman, ...missingMulti];
};

export const buildCarPayloadFromOfficial = (p: KermanMotorProduct): Omit<Car, 'id'> => ({
    name: p.name,
    brand: p.brand,
    technical_specs: p.technical_specs,
    comfort_features: p.comfort_features,
    main_image_url: p.main_image_url,
    front_image_url: p.front_image_url,
    side_image_url: p.side_image_url,
    rear_image_url: p.rear_image_url,
    dashboard_image_url: p.dashboard_image_url,
    interior_image_1_url: p.interior_image_1_url,
    interior_image_2_url: p.interior_image_2_url,
});

/**
 * Display priority order:
 * 0 = KMC
 * 1 = JAC
 * 2 = ایران‌خودرو (IKCO)
 * 3 = سایپا (SAIPA)
 * 4 = هیوندای (Hyundai)
 * 5 = سایر برندها
 */
export const getBrandPriority = (name?: string | null, brand?: string | null): number => {
    const n = normalizeText(name);
    const b = normalizeText(brand);
    const combined = `${b} ${n}`.trim();

    if (
        b === 'kmc' ||
        b.includes('kmc') ||
        b.includes('کی ام سی') ||
        /\bkmc\b/.test(n) ||
        n.includes('کی ام سی')
    ) {
        return 0;
    }

    if (
        b === 'jac' ||
        b.includes('jac') ||
        b.includes('جک') ||
        /\bjac\b/.test(n) ||
        combined.includes('جک ') ||
        n.startsWith('جک')
    ) {
        return 1;
    }

    const official = findKermanMotorProduct({ name: name || '', brand: brand || '' });
    if (official?.brand === 'KMC') return 0;
    if (official?.brand === 'JAC') return 1;

    if (
        b.includes('ایران خودرو') ||
        b.includes('ikco') ||
        combined.includes('ایران خودرو') ||
        /\bikco\b/.test(combined) ||
        b.includes('پژو') ||
        combined.includes('پژو ') ||
        /\bpeugeot\b/.test(combined) ||
        /(^|\s)(دنا|تارا|سورن|سمند|رانا|اریسان|آریسان|ریرا|هایما)(\s|$)/.test(combined)
    ) {
        return 2;
    }

    if (
        b.includes('سایپا') ||
        b.includes('saipa') ||
        combined.includes('سایپا') ||
        /\bsaipa\b/.test(combined) ||
        /(^|\s)(شاهین|کوییک|ساینا|اطلس|سهند|تیبا|پراید)(\s|$)/.test(combined)
    ) {
        return 3;
    }

    if (
        b.includes('هیوندای') ||
        b.includes('هیوندا') ||
        b.includes('hyundai') ||
        combined.includes('هیوندای') ||
        combined.includes('هیوندا') ||
        /\bhyundai\b/.test(combined) ||
        /(^|\s)(توسان|سانتافه|النترا|سوناتا|کونا|اکسنت|آزرا|ازرا|جنسیس|کرتا|i20|i30|tucson|santafe|elantra|sonata|kona|accent|azera|creta)(\s|$)/i.test(combined)
    ) {
        return 4;
    }

    const multi = findMultiBrandProduct({ name: name || '', brand: brand || '' });
    if (multi?.brand === 'IKCO') return 2;
    if (multi?.brand === 'SAIPA') return 3;

    return 5;
};

export const sortByBrandPriority = <T,>(
    items: T[],
    getName: (item: T) => string | null | undefined,
    getBrand?: (item: T) => string | null | undefined
): T[] => {
    return [...items].sort((a, b) => {
        const nameA = getName(a);
        const nameB = getName(b);
        const pA = getBrandPriority(nameA, getBrand?.(a));
        const pB = getBrandPriority(nameB, getBrand?.(b));
        if (pA !== pB) return pA - pB;
        return String(nameA || '').localeCompare(String(nameB || ''), 'fa');
    });
};


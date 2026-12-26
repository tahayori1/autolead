export type PricingStrategy = 'fair_market' | 'fast_sale' | 'max_profit' | 'buy_target';

export interface ManualInquiryQuote {
    id: string;
    label: string;
    priceToman: number;
}

export interface PriceRecommendationInput {
    modelName: string;
    cityLabel: string;
    condition: 'all' | 'zero' | 'used';
    yearLabel?: string;
    refQuotesToman: number[];
    refSourceCount: number;
    divarQuotesToman: number[];
    manualQuotes: ManualInquiryQuote[];
    strategy: PricingStrategy;
    adjustmentPct: number; // -15 to +15
}

export interface SourceSignalBreakdown {
    id: 'references' | 'divar' | 'manual';
    label: string;
    rawCount: number;
    cleanCount: number;
    outlierCount: number;
    minToman: number;
    medianToman: number;
    maxToman: number;
    weightPct: number;
}

export interface PriceRecommendationResult {
    hasData: boolean;
    recommendedToman: number;
    fairMarketToman: number;
    fastSaleToman: number;
    maxProfitToman: number;
    suggestedBuyToman: number;
    safeFloorToman: number;
    safeCeilingToman: number;
    confidenceScore: number; // 0..100
    confidenceLevel: 'very_high' | 'high' | 'medium' | 'low';
    confidenceLabel: string;
    spreadPct: number;
    totalSignalsCount: number;
    breakdown: SourceSignalBreakdown[];
    reasons: string[];
    warnings: string[];
    shareText: string;
}

const calcMedian = (sorted: number[]): number => {
    if (sorted.length === 0) return 0;
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
        ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
        : sorted[mid];
};

const calcPercentile = (sorted: number[], p: number): number => {
    if (sorted.length === 0) return 0;
    if (sorted.length === 1) return sorted[0];
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo));
};

const roundToMarketStep = (toman: number): number => {
    if (!toman || !Number.isFinite(toman)) return 0;
    const step = toman >= 3_000_000_000 ? 10_000_000 : 5_000_000;
    return Math.round(toman / step) * step;
};

const filterOutliers = (raw: number[]): { clean: number[]; outlierCount: number } => {
    const valid = raw
        .filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 150_000_000 && v <= 300_000_000_000)
        .sort((a, b) => a - b);
    if (valid.length < 4) return { clean: valid, outlierCount: 0 };

    const med = calcMedian(valid);
    const q1 = calcPercentile(valid, 0.25);
    const q3 = calcPercentile(valid, 0.75);
    const iqr = q3 - q1;

    const lower = Math.max(med * 0.5, iqr > 0 ? q1 - 1.5 * iqr : med * 0.6);
    const upper = Math.min(med * 1.85, iqr > 0 ? q3 + 1.5 * iqr : med * 1.6);

    const clean = valid.filter((v) => v >= lower && v <= upper);
    if (clean.length === 0) return { clean: valid, outlierCount: 0 };
    return { clean, outlierCount: valid.length - clean.length };
};

export const calculatePriceRecommendation = (
    input: PriceRecommendationInput
): PriceRecommendationResult => {
    const refFiltered = filterOutliers(input.refQuotesToman);
    const divarFiltered = filterOutliers(input.divarQuotesToman);
    const manualFiltered = filterOutliers(input.manualQuotes.map((q) => q.priceToman));

    const hasRef = refFiltered.clean.length > 0;
    const hasDivar = divarFiltered.clean.length > 0;
    const hasManual = manualFiltered.clean.length > 0;

    if (!hasRef && !hasDivar && !hasManual) {
        return {
            hasData: false,
            recommendedToman: 0,
            fairMarketToman: 0,
            fastSaleToman: 0,
            maxProfitToman: 0,
            suggestedBuyToman: 0,
            safeFloorToman: 0,
            safeCeilingToman: 0,
            confidenceScore: 0,
            confidenceLevel: 'low',
            confidenceLabel: 'داده کافی نیست',
            spreadPct: 0,
            totalSignalsCount: 0,
            breakdown: [],
            reasons: [],
            warnings: ['برای پیشنهاد قیمت حداقل یک استعلام از مراجع، دیوار یا استعلام دستی نیاز است.'],
            shareText: '',
        };
    }

    // Dynamic base weights based on condition (used cars trust real Divar ads much more than zero-km references)
    let rawRefW = 0;
    let rawDivarW = 0;
    let rawManualW = 0;

    if (input.condition === 'used') {
        rawRefW = hasRef ? 20 : 0;
        rawDivarW = hasDivar ? 65 : 0;
    } else if (input.condition === 'zero') {
        rawRefW = hasRef ? 55 : 0;
        rawDivarW = hasDivar ? 45 : 0;
    } else {
        rawRefW = hasRef ? 48 : 0;
        rawDivarW = hasDivar ? 52 : 0;
    }

    // Scale weight smoothly by sample strength
    if (hasRef && input.refSourceCount <= 1) rawRefW *= 0.7;
    else if (hasRef && input.refSourceCount >= 4) rawRefW *= 1.15;

    if (hasDivar && divarFiltered.clean.length < 4) rawDivarW *= 0.65;
    else if (hasDivar && divarFiltered.clean.length >= 12) rawDivarW *= 1.15;

    if (hasManual) {
        rawManualW = manualFiltered.clean.length >= 2 ? 42 : 30;
    }

    const totalW = rawRefW + rawDivarW + rawManualW || 1;
    const refPct = Math.round((rawRefW / totalW) * 100);
    const divarPct = Math.round((rawDivarW / totalW) * 100);
    const manualPct = hasManual ? Math.max(0, 100 - refPct - divarPct) : 0;
    const finalRefPct = hasManual ? refPct : hasDivar ? refPct : 100;
    const finalDivarPct = hasManual ? divarPct : hasRef ? Math.max(0, 100 - finalRefPct) : 100;

    const breakdown: SourceSignalBreakdown[] = [];
    let weightedSum = 0;
    let weightedDenom = 0;

    if (hasRef) {
        const med = calcMedian(refFiltered.clean);
        breakdown.push({
            id: 'references',
            label: `مراجع قیمت روز (${input.refSourceCount.toLocaleString('fa-IR')} سایت)`,
            rawCount: input.refQuotesToman.length,
            cleanCount: refFiltered.clean.length,
            outlierCount: refFiltered.outlierCount,
            minToman: refFiltered.clean[0],
            medianToman: med,
            maxToman: refFiltered.clean[refFiltered.clean.length - 1],
            weightPct: finalRefPct,
        });
        weightedSum += med * finalRefPct;
        weightedDenom += finalRefPct;
    }

    if (hasDivar) {
        const med = calcMedian(divarFiltered.clean);
        breakdown.push({
            id: 'divar',
            label: `آگهی‌های زنده دیوار (${input.cityLabel})`,
            rawCount: input.divarQuotesToman.length,
            cleanCount: divarFiltered.clean.length,
            outlierCount: divarFiltered.outlierCount,
            minToman: divarFiltered.clean[0],
            medianToman: med,
            maxToman: divarFiltered.clean[divarFiltered.clean.length - 1],
            weightPct: finalDivarPct,
        });
        weightedSum += med * finalDivarPct;
        weightedDenom += finalDivarPct;
    }

    if (hasManual) {
        const med = calcMedian(manualFiltered.clean);
        breakdown.push({
            id: 'manual',
            label: 'استعلام‌های دستی / تلفنی',
            rawCount: input.manualQuotes.length,
            cleanCount: manualFiltered.clean.length,
            outlierCount: manualFiltered.outlierCount,
            minToman: manualFiltered.clean[0],
            medianToman: med,
            maxToman: manualFiltered.clean[manualFiltered.clean.length - 1],
            weightPct: manualPct,
        });
        weightedSum += med * manualPct;
        weightedDenom += manualPct;
    }

    const baseFairRaw = weightedDenom > 0 ? weightedSum / weightedDenom : 0;

    // Combine all cleaned quotes to estimate safe trading floor/ceiling
    const combinedSorted = [
        ...refFiltered.clean,
        ...divarFiltered.clean,
        ...manualFiltered.clean,
    ].sort((a, b) => a - b);

    const p25 = calcPercentile(combinedSorted, 0.25);
    const p75 = calcPercentile(combinedSorted, 0.75);

    const safeFloorRaw = Math.max(baseFairRaw * 0.93, Math.min(p25, baseFairRaw * 0.97));
    const safeCeilingRaw = Math.min(baseFairRaw * 1.07, Math.max(p75, baseFairRaw * 1.03));

    const fairMarketToman = roundToMarketStep(baseFairRaw);
    const fastSaleToman = roundToMarketStep(Math.min(baseFairRaw * 0.975, (baseFairRaw + safeFloorRaw) / 2));
    const maxProfitToman = roundToMarketStep(Math.max(baseFairRaw * 1.025, (baseFairRaw + safeCeilingRaw) / 2));
    const suggestedBuyToman = roundToMarketStep(baseFairRaw * 0.94);

    const strategyBase =
        input.strategy === 'fast_sale'
            ? fastSaleToman
            : input.strategy === 'max_profit'
            ? maxProfitToman
            : input.strategy === 'buy_target'
            ? suggestedBuyToman
            : fairMarketToman;

    const adjFactor = 1 + Math.max(-15, Math.min(15, input.adjustmentPct)) / 100;
    const recommendedToman = roundToMarketStep(strategyBase * adjFactor);

    // Dispersion & confidence score
    const spreadPct =
        baseFairRaw > 0 ? ((safeCeilingRaw - safeFloorRaw) / baseFairRaw) * 100 : 0;

    let confidenceScore = 25;
    if (hasRef) confidenceScore += Math.min(30, input.refSourceCount * 8);
    if (hasDivar) confidenceScore += Math.min(30, Math.round(divarFiltered.clean.length * 1.5));
    if (hasManual) confidenceScore += Math.min(15, manualFiltered.clean.length * 8);

    if (spreadPct > 18) confidenceScore -= 22;
    else if (spreadPct > 12) confidenceScore -= 12;
    else if (spreadPct <= 6 && combinedSorted.length >= 4) confidenceScore += 8;

    confidenceScore = Math.max(15, Math.min(98, Math.round(confidenceScore)));

    const confidenceLevel: PriceRecommendationResult['confidenceLevel'] =
        confidenceScore >= 82
            ? 'very_high'
            : confidenceScore >= 65
            ? 'high'
            : confidenceScore >= 45
            ? 'medium'
            : 'low';

    const confidenceLabel =
        confidenceLevel === 'very_high'
            ? 'بسیار بالا (قابل استناد قطعی)'
            : confidenceLevel === 'high'
            ? 'بالا'
            : confidenceLevel === 'medium'
            ? 'متوسط (استعلام تکمیلی توصیه می‌شود)'
            : 'محدود (برآورد اولیه)';

    // Plain Persian explanation bullets
    const reasons: string[] = [];
    const warnings: string[] = [];

    if (hasRef) {
        reasons.push(
            `میانه ${input.refSourceCount.toLocaleString('fa-IR')} مرجع قیمت روز با وزن ${finalRefPct.toLocaleString('fa-IR')}٪ محاسبه شد.`
        );
    }
    if (hasDivar) {
        reasons.push(
            `بر اساس ${divarFiltered.clean.length.toLocaleString('fa-IR')} آگهی معتبر دیوار (${input.cityLabel}) با وزن ${finalDivarPct.toLocaleString('fa-IR')}٪ کالیبره شد.`
        );
    }
    if (hasManual) {
        reasons.push(
            `${manualFiltered.clean.length.toLocaleString('fa-IR')} استعلام دستی/تلفنی شما با وزن ${manualPct.toLocaleString('fa-IR')}٪ اعمال شد.`
        );
    }
    if (input.condition === 'used' && hasDivar) {
        reasons.push('به دلیل انتخاب حالت «کارکرده»، وزن اصلی به آگهی‌های واقعی دیوار اختصاص یافت.');
    }

    const totalOutliers = refFiltered.outlierCount + divarFiltered.outlierCount + manualFiltered.outlierCount;
    if (totalOutliers > 0) {
        reasons.push(
            `${totalOutliers.toLocaleString('fa-IR')} قیمت پرت (مثل پیش‌پرداخت اقساط یا آگهی غیرعادی) به‌صورت خودکار حذف شد.`
        );
    }

    if (hasRef && hasDivar) {
        const refMed = calcMedian(refFiltered.clean);
        const divMed = calcMedian(divarFiltered.clean);
        const gapPct = refMed > 0 ? ((divMed - refMed) / refMed) * 100 : 0;
        if (Math.abs(gapPct) >= 8) {
            warnings.push(
                `اختلاف ${Math.abs(gapPct).toFixed(1)}٪ بین دیوار و مراجع وجود دارد؛ سال ساخت، آپشن یا کارکرد آگهی‌ها را تطبیق دهید.`
            );
        }
    }
    if (combinedSorted.length < 3) {
        warnings.push('تعداد کل استعلام‌ها کم است؛ با افزودن استعلام تلفنی یا گسترش محدوده به «کل ایران» دقت را بالا ببرید.');
    }

    const strategyLabel =
        input.strategy === 'fast_sale'
            ? 'فروش سریع'
            : input.strategy === 'max_profit'
            ? 'حداکثر سود / نمایشگاهی'
            : input.strategy === 'buy_target'
            ? 'سقف خرید پیشنهادی'
            : 'منصفانه بازار';

    const fmt = (n: number) => `${Math.round(n).toLocaleString('fa-IR')} تومان`;
    const condText =
        input.condition === 'zero' ? 'صفر کیلومتر' : input.condition === 'used' ? 'کارکرده' : 'بازار';

    const shareText = [
        `پیشنهاد قیمت ${input.modelName} (${condText}${input.yearLabel ? ` • ${input.yearLabel}` : ''})`,
        `محدوده: ${input.cityLabel}`,
        `استراتژی: ${strategyLabel}${input.adjustmentPct !== 0 ? ` (${input.adjustmentPct > 0 ? '+' : ''}${input.adjustmentPct}٪ تعدیل)` : ''}`,
        `قیمت پیشنهادی: ${fmt(recommendedToman)}`,
        `بازه امن معامله: ${fmt(roundToMarketStep(safeFloorRaw))} تا ${fmt(roundToMarketStep(safeCeilingRaw))}`,
        `فروش سریع: ${fmt(fastSaleToman)} | منصفانه: ${fmt(fairMarketToman)} | نمایشگاهی: ${fmt(maxProfitToman)}`,
        `سقف خرید پیشنهادی: ${fmt(suggestedBuyToman)}`,
        `مبنای محاسبه: ${breakdown.map((b) => `${b.label} (${b.weightPct}٪)`).join(' + ')}`,
    ].join('\n');

    return {
        hasData: true,
        recommendedToman,
        fairMarketToman,
        fastSaleToman,
        maxProfitToman,
        suggestedBuyToman,
        safeFloorToman: roundToMarketStep(safeFloorRaw),
        safeCeilingToman: roundToMarketStep(safeCeilingRaw),
        confidenceScore,
        confidenceLevel,
        confidenceLabel,
        spreadPct,
        totalSignalsCount: refFiltered.clean.length + divarFiltered.clean.length + manualFiltered.clean.length,
        breakdown,
        reasons,
        warnings,
        shareText,
    };
};

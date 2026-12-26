import React, { useMemo, useState } from 'react';
import {
    calculatePriceRecommendation,
    type ManualInquiryQuote,
    type PricingStrategy,
} from '../utils/priceRecommendationEngine';
import {
    formatTomanCompact,
    formatTomanFull,
    faToEnDigits,
} from '../utils/carPriceMerger';
import {
    Target,
    Zap,
    Scale,
    TrendingUp,
    ShoppingBag,
    ShieldCheck,
    AlertTriangle,
    Copy,
    Check,
    Plus,
    Trash2,
    SlidersHorizontal,
    Sparkles,
} from 'lucide-react';

interface PriceRecommendationPanelProps {
    modelName: string;
    cityLabel: string;
    condition: 'all' | 'zero' | 'used';
    yearLabel?: string;
    refQuotesToman: number[];
    refSourceCount: number;
    divarQuotesToman: number[];
    onApplyApprovedPrice?: (modelName: string, sourceName: string, priceRial: number) => void;
    showToast?: (message: string, type: 'success' | 'error') => void;
}

const STRATEGY_CARDS: Array<{
    id: PricingStrategy;
    label: string;
    desc: string;
    icon: React.FC<{ className?: string }>;
    activeClass: string;
}> = [
    {
        id: 'buy_target',
        label: 'سقف خرید',
        desc: 'حفظ حاشیه سود خرید',
        icon: ShoppingBag,
        activeClass: 'bg-sky-600 text-white border-sky-600 shadow-sm',
    },
    {
        id: 'fast_sale',
        label: 'فروش سریع',
        desc: 'نقدشدگی بالا',
        icon: Zap,
        activeClass: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
    },
    {
        id: 'fair_market',
        label: 'منصفانه بازار',
        desc: 'تعادل مراجع و دیوار',
        icon: Scale,
        activeClass: 'bg-indigo-600 text-white border-indigo-600 shadow-sm',
    },
    {
        id: 'max_profit',
        label: 'نمایشگاهی',
        desc: 'حداکثر سود فروش',
        icon: TrendingUp,
        activeClass: 'bg-amber-600 text-white border-amber-600 shadow-sm',
    },
];

const PriceRecommendationPanel: React.FC<PriceRecommendationPanelProps> = ({
    modelName,
    cityLabel,
    condition,
    yearLabel,
    refQuotesToman,
    refSourceCount,
    divarQuotesToman,
    onApplyApprovedPrice,
    showToast,
}) => {
    const [strategy, setStrategy] = useState<PricingStrategy>('fair_market');
    const [adjustmentPct, setAdjustmentPct] = useState<number>(0);
    const [manualQuotes, setManualQuotes] = useState<ManualInquiryQuote[]>([]);
    const [newLabel, setNewLabel] = useState('');
    const [newPrice, setNewPrice] = useState('');
    const [showManualForm, setShowManualForm] = useState(false);
    const [copied, setCopied] = useState(false);

    const rec = useMemo(
        () =>
            calculatePriceRecommendation({
                modelName,
                cityLabel,
                condition,
                yearLabel,
                refQuotesToman,
                refSourceCount,
                divarQuotesToman,
                manualQuotes,
                strategy,
                adjustmentPct,
            }),
        [
            modelName,
            cityLabel,
            condition,
            yearLabel,
            refQuotesToman,
            refSourceCount,
            divarQuotesToman,
            manualQuotes,
            strategy,
            adjustmentPct,
        ]
    );

    const handleAddManualInquiry = () => {
        const cleaned = faToEnDigits(newPrice).replace(/[^\d]/g, '');
        const num = Number(cleaned);
        if (!Number.isFinite(num) || num < 50_000_000 || num > 300_000_000_000) {
            showToast?.('مبلغ استعلام را به تومان معتبر وارد کنید (مثلاً 7500000000)', 'error');
            return;
        }
        setManualQuotes((prev) => [
            ...prev,
            {
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                label: newLabel.trim() || `استعلام همکار #${prev.length + 1}`,
                priceToman: Math.round(num),
            },
        ]);
        setNewLabel('');
        setNewPrice('');
    };

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(rec.shareText);
            setCopied(true);
            showToast?.('گزارش پیشنهاد قیمت کپی شد', 'success');
            setTimeout(() => setCopied(false), 1800);
        } catch {
            showToast?.('امکان کپی خودکار وجود نداشت', 'error');
        }
    };

    const confidenceBadgeClass =
        rec.confidenceLevel === 'very_high'
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
            : rec.confidenceLevel === 'high'
            ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800'
            : rec.confidenceLevel === 'medium'
            ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
            : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';

    if (!rec.hasData) return null;

    const rangeSpan = Math.max(1, rec.safeCeilingToman - rec.safeFloorToman);
    const markerPct = Math.max(
        0,
        Math.min(100, ((rec.recommendedToman - rec.safeFloorToman) / rangeSpan) * 100)
    );

    return (
        <section className="rounded-3xl border-2 border-indigo-200 dark:border-indigo-800/80 bg-gradient-to-br from-indigo-50/70 via-white to-emerald-50/50 dark:from-slate-800 dark:via-slate-800 dark:to-indigo-950/30 shadow-sm p-4 sm:p-5 space-y-4">
            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                    <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                        <Target className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                        <span>سیستم پیشنهاد قیمت هوشمند</span>
                        <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                            ({rec.totalSignalsCount.toLocaleString('fa-IR')} استعلام معتبر)
                        </span>
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        محاسبه وزن‌دار بر اساس مراجع قیمت روز، آگهی‌های زنده دیوار ({cityLabel}) و استعلام‌های تلفنی شما با حذف خودکار قیمت‌های پرت.
                    </p>
                </div>

                <span
                    className={`px-3 py-1 rounded-full border text-[11px] font-black flex items-center gap-1.5 ${confidenceBadgeClass}`}
                >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    اطمینان {rec.confidenceScore.toLocaleString('fa-IR')}٪ • {rec.confidenceLabel}
                </span>
            </div>

            {/* Strategy Selector */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {STRATEGY_CARDS.map((card) => {
                    const Icon = card.icon;
                    const isActive = strategy === card.id;
                    const priceVal =
                        card.id === 'buy_target'
                            ? rec.suggestedBuyToman
                            : card.id === 'fast_sale'
                            ? rec.fastSaleToman
                            : card.id === 'max_profit'
                            ? rec.maxProfitToman
                            : rec.fairMarketToman;
                    return (
                        <button
                            key={card.id}
                            type="button"
                            onClick={() => setStrategy(card.id)}
                            className={`rounded-2xl border p-2.5 text-right transition cursor-pointer flex flex-col gap-1 ${
                                isActive
                                    ? card.activeClass
                                    : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-300'
                            }`}
                        >
                            <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-black flex items-center gap-1">
                                    <Icon className="w-3.5 h-3.5" />
                                    {card.label}
                                </span>
                            </div>
                            <div className="text-sm font-black font-mono">
                                {formatTomanCompact(priceVal)}
                            </div>
                            <div
                                className={`text-[10px] ${
                                    isActive ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                {card.desc}
                            </div>
                        </button>
                    );
                })}
            </div>

            {/* Main Recommended Price Banner + Visual Range Bar */}
            <div className="rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                            قیمت پیشنهادی نهایی ({STRATEGY_CARDS.find((s) => s.id === strategy)?.label})
                        </span>
                        <div className="flex flex-wrap items-baseline gap-2 mt-1">
                            <span className="text-2xl sm:text-3xl font-black font-mono text-indigo-700 dark:text-indigo-300">
                                {formatTomanCompact(rec.recommendedToman)} تومان
                            </span>
                            <span className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400">
                                ({formatTomanFull(rec.recommendedToman)})
                            </span>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={handleCopy}
                            className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-black flex items-center gap-1.5 transition cursor-pointer"
                        >
                            {copied ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                                <Copy className="w-3.5 h-3.5" />
                            )}
                            {copied ? 'کپی شد' : 'کپی متن پیشنهاد'}
                        </button>

                        {onApplyApprovedPrice && (
                            <button
                                type="button"
                                onClick={() =>
                                    onApplyApprovedPrice(
                                        modelName,
                                        `پیشنهاد هوشمند (${STRATEGY_CARDS.find((s) => s.id === strategy)?.label})`,
                                        rec.recommendedToman * 10
                                    )
                                }
                                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                            >
                                <Plus className="w-3.5 h-3.5" />
                                ثبت به عنوان قیمت مصوب
                            </button>
                        )}
                    </div>
                </div>

                {/* Safe Floor -> Ceiling Visual Meter */}
                <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        <span>کف امن معامله: <strong className="font-mono text-emerald-700 dark:text-emerald-400">{formatTomanCompact(rec.safeFloorToman)}</strong></span>
                        <span>میانه منصفانه: <strong className="font-mono text-indigo-700 dark:text-indigo-300">{formatTomanCompact(rec.fairMarketToman)}</strong></span>
                        <span>سقف امن معامله: <strong className="font-mono text-rose-700 dark:text-rose-400">{formatTomanCompact(rec.safeCeilingToman)}</strong></span>
                    </div>
                    <div className="relative h-2.5 rounded-full bg-gradient-to-l from-rose-400 via-indigo-400 to-emerald-400">
                        <div
                            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-white border-4 border-indigo-700 shadow-md transition-all"
                            style={{ right: `${100 - markerPct}%`, transform: 'translate(50%, -50%)' }}
                            title={formatTomanFull(rec.recommendedToman)}
                        />
                    </div>
                </div>

                {/* Fine-tune Adjustment Slider */}
                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 shrink-0">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-500" />
                        تعدیل دستی (رنگ/وضعیت بدنه/آپشن):
                    </label>
                    <input
                        type="range"
                        min={-10}
                        max={10}
                        step={0.5}
                        value={adjustmentPct}
                        onChange={(e) => setAdjustmentPct(Number(e.target.value))}
                        className="flex-1 min-w-[140px] accent-indigo-600 cursor-pointer"
                    />
                    <span
                        className={`text-xs font-black font-mono w-14 text-center px-2 py-0.5 rounded-lg ${
                            adjustmentPct === 0
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                : adjustmentPct > 0
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                        }`}
                    >
                        {adjustmentPct > 0 ? '+' : ''}
                        {adjustmentPct}٪
                    </span>
                    {adjustmentPct !== 0 && (
                        <button
                            type="button"
                            onClick={() => setAdjustmentPct(0)}
                            className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer"
                        >
                            بازنشانی
                        </button>
                    )}
                </div>
            </div>

            {/* Signal Weight Breakdown + Manual Inquiry Adder */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                {/* Breakdown */}
                <div className="lg:col-span-7 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {rec.breakdown.map((b) => (
                            <div
                                key={b.id}
                                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/60 p-2.5 space-y-1"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-black text-slate-800 dark:text-slate-100 truncate">
                                        {b.label}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-black shrink-0">
                                        وزن {b.weightPct.toLocaleString('fa-IR')}٪
                                    </span>
                                </div>
                                <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                                    <span>
                                        میانه:{' '}
                                        <strong className="font-mono text-slate-900 dark:text-white">
                                            {formatTomanCompact(b.medianToman)}
                                        </strong>
                                    </span>
                                    <span>
                                        {b.cleanCount.toLocaleString('fa-IR')} داده
                                        {b.outlierCount > 0 && ` (${b.outlierCount} پرت حذف شد)`}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Reasons & Warnings */}
                    <div className="space-y-1 pt-0.5">
                        {rec.reasons.map((r, i) => (
                            <p
                                key={i}
                                className="text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-1.5"
                            >
                                <span className="text-emerald-600 mt-0.5">•</span>
                                <span>{r}</span>
                            </p>
                        ))}
                        {rec.warnings.map((w, i) => (
                            <p
                                key={i}
                                className="text-[11px] font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl px-2.5 py-1.5 flex items-start gap-1.5"
                            >
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{w}</span>
                            </p>
                        ))}
                    </div>
                </div>

                {/* Add Manual Phone / Dealer Inquiry */}
                <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/60 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-800 dark:text-white">
                            افزودن استعلام تلفنی / همکار ({manualQuotes.length.toLocaleString('fa-IR')})
                        </span>
                        <button
                            type="button"
                            onClick={() => setShowManualForm((v) => !v)}
                            className="text-[11px] font-black text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            {showManualForm ? 'بستن' : 'ثبت استعلام'}
                        </button>
                    </div>

                    {showManualForm && (
                        <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                            <input
                                type="text"
                                value={newLabel}
                                onChange={(e) => setNewLabel(e.target.value)}
                                placeholder="منبع استعلام (مثلاً: نمایشگاه ولیعصر)"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:ring-1 focus:ring-indigo-500"
                            />
                            <div className="flex gap-1.5">
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    value={newPrice}
                                    onChange={(e) => setNewPrice(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') handleAddManualInquiry();
                                    }}
                                    placeholder="قیمت به تومان (مثلاً 7600000000)"
                                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono outline-none focus:ring-1 focus:ring-indigo-500"
                                />
                                <button
                                    type="button"
                                    onClick={handleAddManualInquiry}
                                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shrink-0 cursor-pointer"
                                >
                                    افزودن
                                </button>
                            </div>
                        </div>
                    )}

                    {manualQuotes.length === 0 ? (
                        <p className="text-[10px] text-slate-400 leading-5">
                            اگر قیمت تلفنی از همکار یا نمایشگاه دارید ثبت کنید تا فوراً با وزن بالاتر در پیشنهاد قیمت نهایی لحاظ شود.
                        </p>
                    ) : (
                        <div className="space-y-1 max-h-28 overflow-y-auto">
                            {manualQuotes.map((mq) => (
                                <div
                                    key={mq.id}
                                    className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 rounded-lg"
                                >
                                    <span className="font-bold truncate text-slate-700 dark:text-slate-200">
                                        {mq.label}
                                    </span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <span className="font-mono font-black text-indigo-700 dark:text-indigo-300">
                                            {formatTomanCompact(mq.priceToman)}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setManualQuotes((prev) =>
                                                    prev.filter((x) => x.id !== mq.id)
                                                )
                                            }
                                            className="text-slate-400 hover:text-rose-500 cursor-pointer"
                                            title="حذف استعلام"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
};

export default PriceRecommendationPanel;

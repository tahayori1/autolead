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
    Zap,
    Scale,
    TrendingUp,
    ShoppingBag,
    AlertTriangle,
    Copy,
    Check,
    Plus,
    Trash2,
    RotateCcw,
    ChevronDown,
    ChevronUp,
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

const STRATEGY_ITEMS: Array<{
    id: PricingStrategy;
    label: string;
    hint: string;
    icon: React.FC<{ className?: string }>;
}> = [
    { id: 'buy_target', label: 'سقف خرید', hint: 'حاشیه سود امن', icon: ShoppingBag },
    { id: 'fast_sale', label: 'فروش سریع', hint: 'نقدشدگی بالا', icon: Zap },
    { id: 'fair_market', label: 'منصفانه بازار', hint: 'تعادل مراجع و دیوار', icon: Scale },
    { id: 'max_profit', label: 'نمایشگاهی', hint: 'حداکثر سود', icon: TrendingUp },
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
    const [showDetails, setShowDetails] = useState(true);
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
            showToast?.('متن پیشنهاد قیمت کپی شد', 'success');
            setTimeout(() => setCopied(false), 1800);
        } catch {
            showToast?.('امکان کپی خودکار وجود نداشت', 'error');
        }
    };

    if (!rec.hasData) {
        return (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                داده کافی برای پیشنهاد قیمت در دسترس نیست. یک خودرو انتخاب کنید یا استعلام دیوار بگیرید.
            </div>
        );
    }

    const rangeSpan = Math.max(1, rec.safeCeilingToman - rec.safeFloorToman);
    const markerPct = Math.max(
        0,
        Math.min(100, ((rec.recommendedToman - rec.safeFloorToman) / rangeSpan) * 100)
    );
    const activeStrategyLabel = STRATEGY_ITEMS.find((s) => s.id === strategy)?.label || 'منصفانه بازار';
    const confidenceTone =
        rec.confidenceLevel === 'very_high' || rec.confidenceLevel === 'high'
            ? 'text-emerald-700 dark:text-emerald-400'
            : rec.confidenceLevel === 'medium'
            ? 'text-amber-700 dark:text-amber-400'
            : 'text-rose-700 dark:text-rose-400';

    return (
        <div className="space-y-6">
            {/* Primary Recommended Figure + Actions */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800">
                <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span>پیشنهاد نهایی ({activeStrategyLabel})</span>
                        <span aria-hidden="true">·</span>
                        <span>{rec.totalSignalsCount.toLocaleString('fa-IR')} استعلام معتبر</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-bold ${confidenceTone}`}>
                            اطمینان {rec.confidenceScore.toLocaleString('fa-IR')}٪ ({rec.confidenceLabel})
                        </span>
                    </div>
                    <div className="flex flex-wrap items-baseline gap-2.5">
                        <span className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                            {formatTomanCompact(rec.recommendedToman)} تومان
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {formatTomanFull(rec.recommendedToman)}
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={handleCopy}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
                    >
                        {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                        <span>{copied ? 'کپی شد' : 'کپی گزارش'}</span>
                    </button>

                    {onApplyApprovedPrice && (
                        <button
                            type="button"
                            onClick={() =>
                                onApplyApprovedPrice(
                                    modelName,
                                    `پیشنهاد هوشمند (${activeStrategyLabel})`,
                                    rec.recommendedToman * 10
                                )
                            }
                            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
                        >
                            <Plus className="w-4 h-4" />
                            <span>ثبت قیمت مصوب</span>
                        </button>
                    )}
                </div>
            </div>

            {/* 4 Clean Strategy Selector Buttons */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {STRATEGY_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const isActive = strategy === item.id;
                    const priceVal =
                        item.id === 'buy_target'
                            ? rec.suggestedBuyToman
                            : item.id === 'fast_sale'
                            ? rec.fastSaleToman
                            : item.id === 'max_profit'
                            ? rec.maxProfitToman
                            : rec.fairMarketToman;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => setStrategy(item.id)}
                            className={`rounded-xl border px-3.5 py-3 text-right transition cursor-pointer space-y-1 ${
                                isActive
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <div className="flex items-center gap-1.5 text-xs font-bold">
                                <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-slate-500 dark:text-slate-400'}`} />
                                <span className="truncate">{item.label}</span>
                            </div>
                            <div className="text-sm font-black font-mono tabular-nums">
                                {formatTomanCompact(priceVal)}
                            </div>
                            <div className={`text-[11px] truncate ${isActive ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
                                {item.hint}
                            </div>
                        </button>
                    );
                })}
            </div>

            {/* Safe Price Corridor + Manual Fine-Tune Slider */}
            <div className="space-y-4">
                <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                        <span>
                            کف امن <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatTomanCompact(rec.safeFloorToman)}</strong>
                        </span>
                        <span className="hidden sm:inline">
                            میانه <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{formatTomanCompact(rec.fairMarketToman)}</strong>
                        </span>
                        <span>
                            سقف امن <strong className="font-mono tabular-nums text-rose-700 dark:text-rose-400">{formatTomanCompact(rec.safeCeilingToman)}</strong>
                        </span>
                    </div>
                    <div className="relative h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-visible">
                        <div className="absolute inset-0 rounded-full bg-gradient-to-l from-rose-300 via-indigo-400 to-emerald-400 opacity-80" />
                        <div
                            className="absolute top-1/2 w-4 h-4 rounded-full bg-white dark:bg-slate-900 border-[3px] border-indigo-600 shadow-sm transition-all"
                            style={{ right: `${100 - markerPct}%`, transform: 'translate(50%, -50%)' }}
                            title={formatTomanFull(rec.recommendedToman)}
                        />
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                    <label htmlFor="price-adjust-slider" className="text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
                        تعدیل دستی (وضعیت بدنه / آپشن)
                    </label>
                    <input
                        id="price-adjust-slider"
                        type="range"
                        min={-10}
                        max={10}
                        step={0.5}
                        value={adjustmentPct}
                        onChange={(e) => setAdjustmentPct(Number(e.target.value))}
                        className="flex-1 min-w-[140px] accent-indigo-600 cursor-pointer"
                    />
                    <span className="text-xs font-mono font-black tabular-nums w-12 text-center text-slate-800 dark:text-slate-100">
                        {adjustmentPct > 0 ? '+' : ''}
                        {adjustmentPct}٪
                    </span>
                    {adjustmentPct !== 0 && (
                        <button
                            type="button"
                            onClick={() => setAdjustmentPct(0)}
                            className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer"
                        >
                            <RotateCcw className="w-3.5 h-3.5" />
                            بازنشانی
                        </button>
                    )}
                </div>
            </div>

            {/* Warnings (only if any) */}
            {rec.warnings.length > 0 && (
                <div className="space-y-1.5">
                    {rec.warnings.map((w, i) => (
                        <p
                            key={i}
                            className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 rounded-xl px-3.5 py-2.5 flex items-start gap-2"
                        >
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{w}</span>
                        </p>
                    ))}
                </div>
            )}

            {/* Collapsible Details: Calculation Weights + Manual Phone Quotes */}
            <div className="border-t border-slate-200/80 dark:border-slate-800 pt-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                        type="button"
                        onClick={() => setShowDetails((v) => !v)}
                        className="text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-indigo-600 flex items-center gap-1.5 cursor-pointer"
                    >
                        <span>جزئیات محاسبه و وزن منابع</span>
                        {showDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>

                    <button
                        type="button"
                        onClick={() => setShowManualForm((v) => !v)}
                        className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        <span>
                            {showManualForm
                                ? 'بستن فرم استعلام همکار'
                                : `افزودن استعلام تلفنی${manualQuotes.length ? ` (${manualQuotes.length.toLocaleString('fa-IR')})` : ''}`}
                        </span>
                    </button>
                </div>

                {/* Manual Phone Inquiry Form */}
                {showManualForm && (
                    <div className="flex flex-col sm:flex-row gap-2 pb-2">
                        <input
                            type="text"
                            value={newLabel}
                            onChange={(e) => setNewLabel(e.target.value)}
                            placeholder="نام منبع (مثلاً: نمایشگاه ولیعصر)"
                            className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <input
                            type="text"
                            inputMode="numeric"
                            value={newPrice}
                            onChange={(e) => setNewPrice(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleAddManualInquiry();
                            }}
                            placeholder="مبلغ به تومان (مثلاً 7600000000)"
                            className="sm:w-56 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <button
                            type="button"
                            onClick={handleAddManualInquiry}
                            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                        >
                            ثبت
                        </button>
                    </div>
                )}

                {manualQuotes.length > 0 && (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border-y border-slate-100 dark:border-slate-800">
                        {manualQuotes.map((mq) => (
                            <div key={mq.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                                <span className="font-bold text-slate-700 dark:text-slate-200 truncate">
                                    {mq.label}
                                </span>
                                <div className="flex items-center gap-3 shrink-0">
                                    <span className="font-mono tabular-nums font-bold text-indigo-700 dark:text-indigo-300">
                                        {formatTomanCompact(mq.priceToman)} تومان
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setManualQuotes((prev) => prev.filter((x) => x.id !== mq.id))
                                        }
                                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                        title="حذف استعلام"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {showDetails && (
                    <div className="space-y-3">
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                            {rec.breakdown.map((b) => (
                                <div
                                    key={b.id}
                                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                                >
                                    <div className="min-w-0">
                                        <span className="font-bold text-slate-800 dark:text-slate-100">
                                            {b.label}
                                        </span>
                                        <span className="text-slate-400 mx-1.5" aria-hidden="true">·</span>
                                        <span className="text-slate-500 dark:text-slate-400">
                                            {b.cleanCount.toLocaleString('fa-IR')} داده
                                            {b.outlierCount > 0 ? ` (${b.outlierCount} پرت حذف شد)` : ''}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums">
                                        <span className="text-slate-500 dark:text-slate-400">
                                            وزن {b.weightPct.toLocaleString('fa-IR')}٪
                                        </span>
                                        <span className="font-bold text-slate-900 dark:text-white min-w-[84px] text-left">
                                            {formatTomanCompact(b.medianToman)}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>

                        {rec.reasons.length > 0 && (
                            <ul className="space-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
                                {rec.reasons.map((r, i) => (
                                    <li key={i} className="leading-5">
                                        — {r}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default PriceRecommendationPanel;

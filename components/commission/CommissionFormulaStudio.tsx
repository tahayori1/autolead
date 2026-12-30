import React, { useEffect, useState } from 'react';
import {
    Calculator,
    Play,
    Save,
    History,
    ShieldCheck,
    AlertCircle,
    CheckCircle2,
    Sparkles,
} from 'lucide-react';
import {
    AllowedFormulaVariable,
    FormulaAuditEntry,
    PeriodFormulaRecord,
    getPeriodFormulas,
    savePeriodFormula,
    testPeriodFormula,
} from '../../services/commissionServerClient';

const CATEGORIES = [
    { value: 'ANBAR', label: 'فروش انبار' },
    { value: 'AZAD', label: 'فروش آزاد' },
    { value: 'HAVALEH', label: 'حواله' },
    { value: 'LEASING', label: 'لیزینگ' },
    { value: 'REGISTRATION', label: 'ثبت‌نام' },
];

const INTERNATIONAL_PRESETS = [
    {
        title: 'پله‌ای با شتاب‌دهنده (Tiered Accelerator)',
        expr: 'round(grossProfit * baseRate * if(targetAttainmentPct >= 100, 1.25, if(targetAttainmentPct >= 80, 1.0, 0.8)))',
        desc: 'اگر تحقق تارگت ۱۰۰٪ یا بیشتر باشد ضریب ۱.۲۵ و زیر ۸۰٪ ضریب ۰.۸ اعمال می‌شود.',
    },
    {
        title: 'سهم انبار + پاداش تشویقی',
        expr: 'round(max(0, grossProfit) * 0.05 + incentiveBonus)',
        desc: '۵٪ از سود ناخالص به‌اضافه پاداش تشویقی ثابت انبار.',
    },
    {
        title: 'پورسانت سقفی با حداقل تضمینی',
        expr: 'round(clamp(grossProfit * baseRate, fixedBonus, salePrice * 0.02))',
        desc: 'حداقل پاداش ثابت و حداکثر سقف ۲٪ مبلغ فروش معامله.',
    },
    {
        title: 'تقسیم عادلانه معامله اشتراکی (Split Credit)',
        expr: 'round((grossProfit * baseRate + if(isHardDeal == 1, incentiveBonus, 0)) / max(1, participantCount))',
        desc: 'محاسبه دقیق سهم هر کارشناس با پاداش ویژه معاملات سخت.',
    },
];

const FUNCTIONS_LIST = ['if(cond, a, b)', 'min(a, b)', 'max(a, b)', 'round(x)', 'floor(x)', 'ceil(x)', 'abs(x)', 'clamp(x, min, max)'];

const fmtNum = (n: number) => new Intl.NumberFormat('fa-IR').format(Math.round(n));

interface Props {
    periods: Array<{ id: string; title: string }>;
}

export const CommissionFormulaStudio: React.FC<Props> = ({ periods }) => {
    const [periodId, setPeriodId] = useState<string>(periods[0]?.id || '1405-01');
    const [category, setCategory] = useState<string>('AZAD');
    const [expression, setExpression] = useState<string>('round(grossProfit * baseRate)');
    const [description, setDescription] = useState<string>('');
    const [note, setNote] = useState<string>('');
    const [clawbackReservePct, setClawbackReservePct] = useState<number>(5);
    const [acceleratorThresholdPct, setAcceleratorThresholdPct] = useState<number>(100);
    const [acceleratorMultiplier, setAcceleratorMultiplier] = useState<number>(1.25);
    const [enabled, setEnabled] = useState<boolean>(true);

    const [savedFormulas, setSavedFormulas] = useState<PeriodFormulaRecord[]>([]);
    const [audit, setAudit] = useState<FormulaAuditEntry[]>([]);
    const [allowedVariables, setAllowedVariables] = useState<AllowedFormulaVariable[]>([]);
    const [testVars, setTestVars] = useState<Record<string, number>>({
        salePrice: 12_000_000_000,
        purchasePrice: 10_800_000_000,
        dailyPrice: 11_500_000_000,
        grossProfit: 1_200_000_000,
        dailyProfitLoss: 500_000_000,
        downPayment: 3_000_000_000,
        nextBasketAmount: 0,
        participantCount: 1,
        baseRate: 0.1,
        fixedBonus: 20_000_000,
        incentiveBonus: 50_000_000,
        targetAttainmentPct: 105,
        isHardDeal: 0,
    });
    const [testResult, setTestResult] = useState<number | null>(null);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const loadFormulas = async (pid: string) => {
        setLoading(true);
        setError(null);
        try {
            const res = await getPeriodFormulas(pid);
            setSavedFormulas(res.formulas);
            setAudit(res.audit);
            setAllowedVariables(res.allowedVariables || []);
            const current = res.formulas.find((f) => f.category === category);
            if (current) {
                setExpression(current.expression);
                setDescription(current.description || '');
                setClawbackReservePct(Number(current.clawbackReservePct || 0));
                setAcceleratorThresholdPct(Number(current.acceleratorThresholdPct || 100));
                setAcceleratorMultiplier(Number(current.acceleratorMultiplier || 1));
                setEnabled(Boolean(current.enabled));
            }
        } catch (err: any) {
            setError(err?.message || 'خطا در دریافت فرمول‌های دوره');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (periodId) loadFormulas(periodId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [periodId]);

    useEffect(() => {
        const match = savedFormulas.find((f) => f.category === category);
        if (match) {
            setExpression(match.expression);
            setDescription(match.description || '');
            setClawbackReservePct(Number(match.clawbackReservePct || 0));
            setAcceleratorThresholdPct(Number(match.acceleratorThresholdPct || 100));
            setAcceleratorMultiplier(Number(match.acceleratorMultiplier || 1));
            setEnabled(Boolean(match.enabled));
        }
    }, [category, savedFormulas]);

    const handleTest = async () => {
        setError(null);
        setNotice(null);
        try {
            const res = await testPeriodFormula(expression, testVars);
            setTestResult(res.result);
        } catch (err: any) {
            setTestResult(null);
            setError(err?.message || 'خطا در آزمایش فرمول');
        }
    };

    const handleSave = async () => {
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            await savePeriodFormula({
                periodId,
                category,
                expression,
                description,
                note: note || 'ذخیره از ابزار فرمول‌نویس مدیر کل',
                clawbackReservePct,
                acceleratorThresholdPct,
                acceleratorMultiplier,
                enabled,
            });
            setNote('');
            setNotice('فرمول دوره با موفقیت ذخیره و در تاریخچه ممیزی ثبت شد.');
            await loadFormulas(periodId);
        } catch (err: any) {
            setError(err?.message || 'خطا در ذخیره فرمول');
        } finally {
            setSaving(false);
        }
    };

    const insertToken = (token: string) => {
        setExpression((prev) => `${prev}${prev.endsWith(' ') || prev === '' ? '' : ' '}${token}`);
    };

    return (
        <div className="space-y-6" dir="rtl">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                        <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                            <Calculator className="w-5 h-5 text-indigo-600" />
                            استودیو فرمول‌نویس کمیسیون هر دوره (ویژه مدیر کل)
                        </h2>
                        <p className="text-xs text-slate-500 mt-1">
                            تنظیم ایمن فرمول محاسبه، شتاب‌دهنده تارگت (Accelerator) و ذخیره احتیاطی لغو (Clawback) به تفکیک دوره و دسته معامله.
                        </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        موتور ارزیاب ایمن (بدون eval)
                    </span>
                </div>

                {error && (
                    <div className="mt-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl p-3 text-xs flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        {error}
                    </div>
                )}
                {notice && (
                    <div className="mt-4 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl p-3 text-xs flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        {notice}
                    </div>
                )}

                <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">انتخاب دوره مالی</label>
                        {periods.length > 0 ? (
                            <select
                                value={periodId}
                                onChange={(e) => setPeriodId(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            >
                                {periods.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.title || p.id}
                                    </option>
                                ))}
                            </select>
                        ) : (
                            <input
                                type="text"
                                value={periodId}
                                onChange={(e) => setPeriodId(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                            />
                        )}
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">دسته معامله</label>
                        <select
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                            {CATEGORIES.map((c) => (
                                <option key={c.value} value={c.value}>
                                    {c.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="flex items-end pb-1">
                        <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={enabled}
                                onChange={(e) => setEnabled(e.target.checked)}
                                className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                            />
                            فرمول سفارشی برای این دوره فعال باشد
                        </label>
                    </div>
                </div>

                {/* International Best Practice Presets */}
                <div className="mt-5">
                    <div className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                        الگوهای استاندارد بین‌المللی (برای درج سریع کلیک کنید):
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {INTERNATIONAL_PRESETS.map((p) => (
                            <button
                                key={p.title}
                                type="button"
                                onClick={() => {
                                    setExpression(p.expr);
                                    setDescription(p.desc);
                                }}
                                className="text-right p-3 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40 transition"
                            >
                                <div className="text-xs font-extrabold text-slate-800">{p.title}</div>
                                <div className="text-[11px] text-slate-500 mt-0.5">{p.desc}</div>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Expression Editor */}
                <div className="mt-5">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                        عبارت فرمول محاسبه (مقادیر به ریال)
                    </label>
                    <textarea
                        dir="ltr"
                        rows={3}
                        value={expression}
                        onChange={(e) => setExpression(e.target.value)}
                        className="w-full p-3 rounded-xl border border-slate-300 font-mono text-sm bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        placeholder="round(grossProfit * baseRate)"
                    />

                    {/* Variable chips */}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                        {allowedVariables.map((v) => (
                            <button
                                key={v.name}
                                type="button"
                                onClick={() => insertToken(v.name)}
                                className="px-2 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-[11px] font-mono"
                                title={v.label}
                            >
                                {v.name}
                                <span className="font-sans text-[10px] text-sky-600 mr-1">({v.label})</span>
                            </button>
                        ))}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                        {FUNCTIONS_LIST.map((fn) => (
                            <button
                                key={fn}
                                type="button"
                                onClick={() => insertToken(fn.split('(')[0] + '(')}
                                className="px-2 py-0.5 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 text-[11px] font-mono"
                            >
                                {fn}
                            </button>
                        ))}
                    </div>
                </div>

                {/* Policy Controls */}
                <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                    <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            ذخیره احتیاطی لغو / Clawback (%)
                        </label>
                        <input
                            type="number"
                            min={0}
                            max={50}
                            step={0.5}
                            value={clawbackReservePct}
                            onChange={(e) => setClawbackReservePct(Number(e.target.value))}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
                        />
                    </div>
                    <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            آستانه شتاب‌دهنده تارگت (%)
                        </label>
                        <input
                            type="number"
                            min={10}
                            max={300}
                            step={5}
                            value={acceleratorThresholdPct}
                            onChange={(e) => setAcceleratorThresholdPct(Number(e.target.value))}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
                        />
                    </div>
                    <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            ضریب شتاب‌دهنده (Accelerator Multiplier)
                        </label>
                        <input
                            type="number"
                            min={0.5}
                            max={5}
                            step={0.05}
                            value={acceleratorMultiplier}
                            onChange={(e) => setAcceleratorMultiplier(Number(e.target.value))}
                            className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
                        />
                    </div>
                </div>

                {/* Live Sandbox Test */}
                <div className="mt-5 grid grid-cols-2 md:grid-cols-5 gap-2">
                    {[
                        ['grossProfit', 'سود ناخالص'],
                        ['salePrice', 'قیمت فروش'],
                        ['baseRate', 'نرخ پایه'],
                        ['targetAttainmentPct', 'تحقق تارگت %'],
                        ['participantCount', 'تعداد نفرات'],
                    ].map(([key, label]) => (
                        <div key={key}>
                            <label className="block text-[10px] font-bold text-slate-500 mb-0.5">{label}</label>
                            <input
                                type="number"
                                value={testVars[key] ?? 0}
                                onChange={(e) =>
                                    setTestVars((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono"
                            />
                        </div>
                    ))}
                </div>

                <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <input
                            type="text"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="یادداشت تغییر برای ثبت در تاریخچه ممیزی..."
                            className="px-3 py-2 rounded-xl border border-slate-200 text-xs w-64"
                        />
                        <button
                            type="button"
                            onClick={handleTest}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition"
                        >
                            <Play className="w-3.5 h-3.5" />
                            آزمایش فرمول
                        </button>
                        <button
                            type="button"
                            disabled={saving || loading}
                            onClick={handleSave}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 text-white text-xs font-bold transition shadow-sm"
                        >
                            <Save className="w-3.5 h-3.5" />
                            {saving ? 'در حال ذخیره...' : 'ذخیره فرمول دوره'}
                        </button>
                    </div>

                    {testResult !== null && (
                        <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                            خروجی تست: {fmtNum(testResult)} ریال ({fmtNum(Math.round(testResult / 10))} تومان)
                        </div>
                    )}
                </div>
            </div>

            {/* Formula Audit Log */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h3 className="text-sm font-extrabold text-slate-800 mb-3 flex items-center gap-2">
                    <History className="w-4 h-4 text-slate-600" />
                    تاریخچه تغییرات فرمول‌های این دوره (Audit Trail)
                </h3>
                <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right">
                        <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                <th className="py-2 px-3 font-bold">دسته</th>
                                <th className="py-2 px-3 font-bold">فرمول جدید</th>
                                <th className="py-2 px-3 font-bold">یادداشت</th>
                                <th className="py-2 px-3 font-bold">ویرایش توسط</th>
                                <th className="py-2 px-3 font-bold">زمان</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {audit.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="py-6 text-center text-slate-400">
                                        هنوز تغییری برای این دوره ثبت نشده است.
                                    </td>
                                </tr>
                            ) : (
                                audit.map((entry) => (
                                    <tr key={entry.id} className="hover:bg-slate-50">
                                        <td className="py-2 px-3 font-bold text-slate-700">{entry.category}</td>
                                        <td className="py-2 px-3 font-mono text-[11px] text-indigo-700" dir="ltr">
                                            {entry.newExpression}
                                        </td>
                                        <td className="py-2 px-3 text-slate-600">{entry.note || '—'}</td>
                                        <td className="py-2 px-3 text-slate-500">{entry.changedBy || '—'}</td>
                                        <td className="py-2 px-3 text-slate-400">
                                            {entry.changedAt
                                                ? new Date(entry.changedAt).toLocaleString('fa-IR')
                                                : '—'}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

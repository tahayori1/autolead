import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
} from 'recharts';
import {
    Shuffle,
    Calendar,
    Users,
    Download,
    RefreshCw,
    Plus,
    Trash2,
    Save,
    ArrowLeftRight,
    AlertCircle,
    CheckCircle2,
    Printer,
    X,
} from 'lucide-react';
import type { MyProfile } from '../types';
import {
    fetchCounterOverview,
    saveCounterStations,
    saveCounterSettings,
    runCounterDraw,
    swapCounterSlot,
    deleteCounterDraw,
    type CounterOverviewResponse,
    type CounterStation,
    type CounterSettings,
    type CounterDraw,
    type RotationMode,
} from '../services/counterRotationClient';

interface CounterRotationPageProps {
    loggedInUser: MyProfile | null;
}

type PageTab = 'schedule' | 'fairness' | 'history' | 'manage';

const WEEKDAYS = [
    { idx: 0, label: 'شنبه', short: 'ش' },
    { idx: 1, label: 'یکشنبه', short: 'ی' },
    { idx: 2, label: 'دوشنبه', short: 'د' },
    { idx: 3, label: 'سه‌شنبه', short: 'س' },
    { idx: 4, label: 'چهارشنبه', short: 'چ' },
    { idx: 5, label: 'پنج‌شنبه', short: 'پ' },
    { idx: 6, label: 'جمعه', short: 'ج' },
];

const MODE_META: Record<RotationMode, { label: string; desc: string }> = {
    FAIR_WEIGHTED_LOTTERY: {
        label: 'قرعه‌کشی عادلانه با حافظه چرخشی',
        desc: 'افرادی که کمتر در محل‌های پرتردد (مثل ورودی) بوده‌اند با قرعه‌کشی امن در اولویت قرار می‌گیرند تا نوبت به همه برسد.',
    },
    STRICT_ROUND_ROBIN: {
        label: 'چرخش نوبتی دقیق',
        desc: 'ترتیب اعضا به‌صورت منظم و چرخشی هر روز جابجا می‌شود تا بدون تکرار متوالی همگی نوبت بگیرند.',
    },
    PURE_LOTTERY: {
        label: 'قرعه‌کشی کاملاً تصادفی',
        desc: 'توزیع کاملاً تصادفی بین اعضا با رعایت ظرفیت روزانه هر محل.',
    },
};

const COLOR_DOT_MAP: Record<string, string> = {
    emerald: 'bg-emerald-500',
    sky: 'bg-sky-500',
    indigo: 'bg-indigo-500',
    amber: 'bg-amber-500',
    rose: 'bg-rose-500',
    slate: 'bg-slate-400',
};

const COLOR_OPTIONS = [
    { key: 'emerald', label: 'سبز' },
    { key: 'sky', label: 'آبی' },
    { key: 'indigo', label: 'نیلی' },
    { key: 'amber', label: 'کهربایی' },
    { key: 'rose', label: 'زرشکی' },
    { key: 'slate', label: 'خاکستری' },
];

const formatFaDate = (isoDate: string): string => {
    try {
        const [y, m, d] = isoDate.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
        return new Intl.DateTimeFormat('fa-IR', {
            timeZone: 'Asia/Tehran',
            month: '2-digit',
            day: '2-digit',
        }).format(dt);
    } catch {
        return isoDate;
    }
};

const exportDrawCsv = (
    draw: CounterDraw,
    nameByUsername: Map<string, string>
) => {
    const stations = draw.stationsSnapshot.filter((s) => s.isActive);
    const headers = ['تاریخ', 'روز هفته', ...stations.map((s) => `${s.title} (${s.customerLevel || '—'})`)];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [headers.map(esc).join(',')];

    for (const day of draw.assignments) {
        const line = [
            day.date,
            day.dayLabel,
            ...stations.map((s) => {
                const users = day.slots[s.id] || [];
                return users.map((u) => nameByUsername.get(u) || u).join('، ') || '—';
            }),
        ];
        rows.push(line.map(esc).join(','));
    }

    const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `counter-rotation-${draw.startDate}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};

export const CounterRotationPage: React.FC<CounterRotationPageProps> = ({ loggedInUser }) => {
    const [tab, setTab] = useState<PageTab>('schedule');
    const [data, setData] = useState<CounterOverviewResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

    const [selectedDrawId, setSelectedDrawId] = useState<string>('');
    const [fairnessScope, setFairnessScope] = useState<'active' | 'cumulative'>('active');

    // Editable drafts for manager tab
    const [draftStations, setDraftStations] = useState<CounterStation[]>([]);
    const [draftSettings, setDraftSettings] = useState<CounterSettings>({
        mode: 'FAIR_WEIGHTED_LOTTERY',
        activeDays: [0, 1, 2, 3, 4, 5],
        participants: [],
        noConsecutiveRepeat: true,
        useHistoricalBalance: true,
    });
    const [drawTitle, setDrawTitle] = useState('');
    const [drawStartDate, setDrawStartDate] = useState('');
    const [drawDaysCount, setDrawDaysCount] = useState(7);

    const [savingStations, setSavingStations] = useState(false);
    const [savingSettings, setSavingSettings] = useState(false);
    const [runningDraw, setRunningDraw] = useState(false);

    // Swap modal state
    const [swapModal, setSwapModal] = useState<{
        date: string;
        dayLabel: string;
        fromStationId: string;
        username: string;
        toStationId: string;
        swapWithUsername: string;
    } | null>(null);
    const [swapping, setSwapping] = useState(false);

    const showToast = (kind: 'success' | 'error', text: string) => {
        setToast({ kind, text });
        window.setTimeout(() => setToast(null), 4000);
    };

    const loadOverview = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetchCounterOverview();
            setData(res);
            setDraftStations(res.stations.map((s) => ({ ...s, dailyCapacity: { ...(s.dailyCapacity || {}) } })));
            setDraftSettings({
                ...res.settings,
                activeDays: [...res.settings.activeDays],
                participants: [...res.settings.participants],
            });
            setDrawStartDate((prev) => prev || res.todayIso);
            setSelectedDrawId((prev) => {
                if (prev && res.draws.some((d) => d.id === prev)) return prev;
                return res.activeDraw?.id || res.draws[0]?.id || '';
            });
        } catch (e: any) {
            setError(e?.message || 'خطا در بارگذاری اطلاعات نوبت‌دهی کانتر');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadOverview();
    }, [loadOverview]);

    const nameByUsername = useMemo(() => {
        const m = new Map<string, string>();
        data?.staff.forEach((s) => m.set(s.username, s.fullName));
        data?.cumulativeStats.forEach((s) => {
            if (!m.has(s.username)) m.set(s.username, s.fullName);
        });
        return m;
    }, [data]);

    const currentDraw = useMemo(() => {
        if (!data) return null;
        return data.draws.find((d) => d.id === selectedDrawId) || data.activeDraw || null;
    }, [data, selectedDrawId]);

    const myUsername = (loggedInUser?.username || '').trim();
    const myTodayStation = useMemo(() => {
        if (!data?.todayAssignment || !myUsername) return null;
        for (const st of data.activeDraw?.stationsSnapshot || data.stations) {
            const list = data.todayAssignment.slots[st.id] || [];
            if (list.some((u) => u.toLowerCase() === myUsername.toLowerCase())) {
                return st;
            }
        }
        return null;
    }, [data, myUsername]);

    const handleSaveStations = async () => {
        setSavingStations(true);
        try {
            const res = await saveCounterStations(draftStations);
            setDraftStations(res.stations);
            showToast('success', 'محل‌ها و ظرفیت‌های کانتر با موفقیت ذخیره شدند.');
            await loadOverview();
        } catch (e: any) {
            showToast('error', e?.message || 'خطا در ذخیره محل‌ها');
        } finally {
            setSavingStations(false);
        }
    };

    const handleSaveSettings = async () => {
        setSavingSettings(true);
        try {
            const res = await saveCounterSettings(draftSettings);
            setDraftSettings(res.settings);
            showToast('success', 'تنظیمات چرخش و اعضا ذخیره شد.');
            await loadOverview();
        } catch (e: any) {
            showToast('error', e?.message || 'خطا در ذخیره تنظیمات');
        } finally {
            setSavingSettings(false);
        }
    };

    const handleRunDraw = async () => {
        setRunningDraw(true);
        try {
            // Save latest station & setting edits first if manager modified them
            await saveCounterStations(draftStations);
            await saveCounterSettings(draftSettings);
            const res = await runCounterDraw({
                title: drawTitle.trim() || undefined,
                startDate: drawStartDate || data?.todayIso || '',
                daysCount: drawDaysCount,
                mode: draftSettings.mode,
                activeDays: draftSettings.activeDays,
                participants: draftSettings.participants,
                noConsecutiveRepeat: draftSettings.noConsecutiveRepeat,
                useHistoricalBalance: draftSettings.useHistoricalBalance,
            });
            setDrawTitle('');
            await loadOverview();
            setSelectedDrawId(res.draw.id);
            setTab('schedule');
            showToast('success', `قرعه‌کشی جدید (${res.draw.drawCode}) با شاخص عدالت ${res.draw.fairnessScore}٪ منتشر شد.`);
        } catch (e: any) {
            showToast('error', e?.message || 'خطا در اجرای قرعه‌کشی');
        } finally {
            setRunningDraw(false);
        }
    };

    const handleConfirmSwap = async () => {
        if (!swapModal || !currentDraw) return;
        setSwapping(true);
        try {
            await swapCounterSlot(currentDraw.id, {
                date: swapModal.date,
                fromStationId: swapModal.fromStationId,
                toStationId: swapModal.toStationId,
                username: swapModal.username,
                swapWithUsername: swapModal.swapWithUsername || undefined,
            });
            setSwapModal(null);
            await loadOverview();
            showToast('success', 'جابجایی نوبت انجام شد و شاخص عدالت بروزرسانی گردید.');
        } catch (e: any) {
            showToast('error', e?.message || 'خطا در جابجایی نوبت');
        } finally {
            setSwapping(false);
        }
    };

    const handleDeleteDraw = async (drawId: string) => {
        try {
            await deleteCounterDraw(drawId);
            showToast('success', 'برنامه حذف شد.');
            await loadOverview();
        } catch (e: any) {
            showToast('error', e?.message || 'خطا در حذف برنامه');
        }
    };

    const fairnessRows = fairnessScope === 'cumulative'
        ? data?.cumulativeStats || []
        : currentDraw?.stats || [];
    const fairnessScore = fairnessScope === 'cumulative'
        ? data?.cumulativeFairnessScore ?? 100
        : currentDraw?.fairnessScore ?? 100;
    const fairnessStations = (fairnessScope === 'cumulative'
        ? data?.stations || []
        : currentDraw?.stationsSnapshot || data?.stations || []
    ).filter((s) => s.isActive);

    const fairnessChartData = useMemo(
        () =>
            fairnessRows.slice(0, 14).map((m) => ({
                name: m.fullName.length > 12 ? `${m.fullName.slice(0, 12)}…` : m.fullName,
                score: m.weightedScore,
                shifts: m.totalShifts,
            })),
        [fairnessRows]
    );

    const updateStationField = (idx: number, patch: Partial<CounterStation>) => {
        setDraftStations((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
    };

    const updateStationDailyCap = (idx: number, dayIdx: number, val: string) => {
        setDraftStations((prev) =>
            prev.map((s, i) => {
                if (i !== idx) return s;
                const nextDaily = { ...(s.dailyCapacity || {}) };
                if (val === '') delete nextDaily[String(dayIdx)];
                else {
                    const num = Math.max(0, Math.min(30, Number(val)));
                    if (Number.isFinite(num)) nextDaily[String(dayIdx)] = Math.round(num);
                }
                return { ...s, dailyCapacity: nextDaily };
            })
        );
    };

    const addNewStation = () => {
        setDraftStations((prev) => [
            ...prev,
            {
                id: `station-${Date.now().toString(36)}`,
                title: 'محل جدید',
                customerLevel: 'مشتری حضوری متوسط',
                description: '',
                capacity: 1,
                priorityWeight: 2,
                dailyCapacity: {},
                sortOrder: prev.length + 1,
                isActive: true,
                colorKey: 'amber',
            },
        ]);
    };

    const removeStation = (idx: number) => {
        setDraftStations((prev) => prev.filter((_, i) => i !== idx));
    };

    const toggleActiveDay = (dayIdx: number) => {
        setDraftSettings((prev) => {
            const exists = prev.activeDays.includes(dayIdx);
            const next = exists
                ? prev.activeDays.filter((d) => d !== dayIdx)
                : [...prev.activeDays, dayIdx].sort((a, b) => a - b);
            return { ...prev, activeDays: next.length > 0 ? next : [dayIdx] };
        });
    };

    const toggleParticipant = (username: string) => {
        setDraftSettings((prev) => {
            const current =
                prev.participants.length > 0
                    ? prev.participants
                    : (data?.staff || []).map((s) => s.username);
            const exists = current.includes(username);
            const next = exists ? current.filter((u) => u !== username) : [...current, username];
            return { ...prev, participants: next };
        });
    };

    const isParticipantChecked = (username: string) =>
        draftSettings.participants.length === 0 || draftSettings.participants.includes(username);

    const todayStationsList = (data?.activeDraw?.stationsSnapshot || data?.stations || []).filter((s) => s.isActive);
    const activeDrawStations = (currentDraw?.stationsSnapshot || data?.stations || []).filter((s) => s.isActive);

    return (
        <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6" dir="rtl">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5 print:pb-3">
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
                        نوبت‌دهی و قرعه‌کشی کانتر حضوری
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                        برنامه چرخشی شفاف استقرار پرسنل در محل‌های حضوری با امتیاز اهمیت، ظرفیت روزانه و اندازه‌گیری عدالت توزیع
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
                    <button
                        type="button"
                        onClick={loadOverview}
                        disabled={loading}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px] whitespace-nowrap shrink-0"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                        بروزرسانی
                    </button>
                    {currentDraw && (
                        <>
                            <button
                                type="button"
                                onClick={() => exportDrawCsv(currentDraw, nameByUsername)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px] whitespace-nowrap shrink-0"
                            >
                                <Download className="w-3.5 h-3.5" />
                                خروجی CSV
                            </button>
                            <button
                                type="button"
                                onClick={() => window.print()}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px] whitespace-nowrap shrink-0"
                            >
                                <Printer className="w-3.5 h-3.5" />
                                چاپ برنامه
                            </button>
                        </>
                    )}
                    {data?.canManage && (
                        <button
                            type="button"
                            onClick={() => setTab('manage')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-sky-600 text-white hover:bg-slate-800 dark:hover:bg-sky-500 min-h-[40px] whitespace-nowrap shrink-0"
                        >
                            <Shuffle className="w-3.5 h-3.5" />
                            قرعه‌کشی و تنظیمات
                        </button>
                    )}
                </div>
            </div>

            {/* Toast Notification */}
            {toast && (
                <div
                    className={`flex items-center gap-2 px-4 py-3 rounded-xl border text-xs sm:text-sm print:hidden ${
                        toast.kind === 'success'
                            ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                            : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                    }`}
                >
                    {toast.kind === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                        <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{toast.text}</span>
                </div>
            )}

            {error && (
                <div className="flex items-center gap-2 p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-sm">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {/* Tabs */}
            <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto print:hidden">
                {(
                    [
                        { id: 'schedule', label: 'برنامه و جایگاه امروز' },
                        { id: 'fairness', label: 'عدالت و آمار چرخش' },
                        { id: 'history', label: `تاریخچه قرعه‌کشی‌ها (${(data?.draws.length || 0).toLocaleString('fa-IR')})` },
                        ...(data?.canManage ? [{ id: 'manage', label: 'مدیریت محل‌ها و قرعه‌کشی' }] : []),
                    ] as Array<{ id: PageTab; label: string }>
                ).map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setTab(t.id)}
                        className={`px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                            tab === t.id
                                ? 'border-sky-600 text-sky-700 dark:text-sky-400 dark:border-sky-400'
                                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                    >
                        {t.label}
                    </button>
                ))}
            </div>

            {loading && !data ? (
                <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {Array.from({ length: 4 }).map((_, i) => (
                            <div key={i} className="h-32 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
                        ))}
                    </div>
                    <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
                </div>
            ) : data ? (
                <>
                    {/* ===================== TAB 1: SCHEDULE & TODAY ===================== */}
                    {tab === 'schedule' && (
                        <div className="space-y-6">
                            {/* Current User Highlight */}
                            {myTodayStation && (
                                <div className="px-5 py-3.5 rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/80 dark:bg-sky-950/30 flex flex-wrap items-center justify-between gap-2 text-sm">
                                    <div className="text-slate-800 dark:text-slate-100">
                                        جایگاه امروز شما: <strong className="text-sky-700 dark:text-sky-300">{myTodayStation.title}</strong>
                                        <span className="text-xs text-slate-500 dark:text-slate-400 mr-2">
                                            ({myTodayStation.customerLevel} · وزن اهمیت {myTodayStation.priorityWeight.toLocaleString('fa-IR')})
                                        </span>
                                    </div>
                                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                        امروز {formatFaDate(data.todayIso)}
                                    </span>
                                </div>
                            )}

                            {/* Today's Stations Board */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                {todayStationsList.map((st) => {
                                    const assigned = data.todayAssignment?.slots[st.id] || [];
                                    return (
                                        <div
                                            key={st.id}
                                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                                                        <span className={`w-2 h-2 rounded-full shrink-0 ${COLOR_DOT_MAP[st.colorKey] || 'bg-slate-400'}`} />
                                                        <span className="truncate">{st.title}</span>
                                                    </h2>
                                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                        {st.customerLevel}
                                                        <span className="mx-1.5" aria-hidden="true">·</span>
                                                        <span className="tabular-nums">ظرفیت {st.capacity.toLocaleString('fa-IR')} نفر</span>
                                                        <span className="mx-1.5" aria-hidden="true">·</span>
                                                        <span className="tabular-nums">اهمیت {st.priorityWeight.toLocaleString('fa-IR')}</span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5 flex-1">
                                                {assigned.length === 0 ? (
                                                    <p className="text-xs text-slate-400">
                                                        {data.todayAssignment ? 'خالی' : 'برنامه امروز هنوز منتشر نشده'}
                                                    </p>
                                                ) : (
                                                    <ul className="space-y-1.5">
                                                        {assigned.map((u) => {
                                                            const isMe = u.toLowerCase() === myUsername.toLowerCase();
                                                            return (
                                                                <li
                                                                    key={u}
                                                                    className={`text-xs flex items-center justify-between gap-2 ${
                                                                        isMe
                                                                            ? 'font-bold text-sky-700 dark:text-sky-300'
                                                                            : 'text-slate-700 dark:text-slate-200'
                                                                    }`}
                                                                >
                                                                    <span className="truncate">
                                                                        {nameByUsername.get(u) || u}
                                                                        {isMe ? ' (شما)' : ''}
                                                                    </span>
                                                                </li>
                                                            );
                                                        })}
                                                    </ul>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Weekly Rotation Grid */}
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                                    <div className="min-w-0">
                                        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                            {currentDraw ? currentDraw.title : 'جدول چرخشی هفتگی'}
                                        </h2>
                                        {currentDraw && (
                                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                                <span>کد قرعه: {currentDraw.drawCode}</span>
                                                <span aria-hidden="true">·</span>
                                                <span>{MODE_META[currentDraw.mode]?.label || currentDraw.mode}</span>
                                                <span aria-hidden="true">·</span>
                                                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                                    شاخص عدالت: {currentDraw.fairnessScore.toLocaleString('fa-IR')}٪
                                                </span>
                                            </div>
                                        )}
                                    </div>

                                    {data.draws.length > 1 && (
                                        <select
                                            aria-label="انتخاب برنامه"
                                            value={selectedDrawId}
                                            onChange={(e) => setSelectedDrawId(e.target.value)}
                                            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 print:hidden"
                                        >
                                            {data.draws.map((d) => (
                                                <option key={d.id} value={d.id}>
                                                    {d.title} ({d.drawCode})
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                </div>

                                {!currentDraw ? (
                                    <div className="p-10 text-center space-y-3">
                                        <Calendar className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                                        <p className="text-sm text-slate-600 dark:text-slate-300">
                                            هنوز برنامه قرعه‌کشی ثبت نشده است.
                                        </p>
                                        {data.canManage && (
                                            <button
                                                type="button"
                                                onClick={() => setTab('manage')}
                                                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-sky-600 text-white hover:bg-slate-800 dark:hover:bg-sky-500"
                                            >
                                                <Shuffle className="w-3.5 h-3.5" />
                                                اجرای اولین قرعه‌کشی
                                            </button>
                                        )}
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-right text-xs">
                                            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                                <tr>
                                                    <th className="px-4 py-3 font-medium whitespace-nowrap">روز / تاریخ</th>
                                                    {activeDrawStations.map((st) => (
                                                        <th key={st.id} className="px-4 py-3 font-medium whitespace-nowrap">
                                                            <div>{st.title}</div>
                                                            <div className="text-[10px] font-normal text-slate-400">
                                                                {st.customerLevel} · ظرفیت {st.capacity.toLocaleString('fa-IR')}
                                                            </div>
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                {currentDraw.assignments.map((day) => {
                                                    const isToday = day.date === data.todayIso;
                                                    return (
                                                        <tr
                                                            key={day.date}
                                                            className={
                                                                isToday
                                                                    ? 'bg-sky-50/50 dark:bg-sky-950/20'
                                                                    : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                                                            }
                                                        >
                                                            <td className="px-4 py-3 whitespace-nowrap align-top">
                                                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                                                    {day.dayLabel}
                                                                    {isToday && (
                                                                        <span className="text-[10px] text-sky-600 dark:text-sky-400 mr-1.5">
                                                                            (امروز)
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                                                    {formatFaDate(day.date)}
                                                                </div>
                                                            </td>
                                                            {activeDrawStations.map((st) => {
                                                                const users = day.slots[st.id] || [];
                                                                return (
                                                                    <td key={st.id} className="px-4 py-3 align-top">
                                                                        {users.length === 0 ? (
                                                                            <span className="text-slate-300 dark:text-slate-600">—</span>
                                                                        ) : (
                                                                            <div className="space-y-1">
                                                                                {users.map((u) => {
                                                                                    const isMe = u.toLowerCase() === myUsername.toLowerCase();
                                                                                    return (
                                                                                        <div
                                                                                            key={u}
                                                                                            className="flex items-center justify-between gap-2 group"
                                                                                        >
                                                                                            <span
                                                                                                className={
                                                                                                    isMe
                                                                                                        ? 'font-bold text-sky-700 dark:text-sky-300'
                                                                                                        : 'text-slate-800 dark:text-slate-200'
                                                                                                }
                                                                                            >
                                                                                                {nameByUsername.get(u) || u}
                                                                                            </span>
                                                                                            {data.canManage && (
                                                                                                <button
                                                                                                    type="button"
                                                                                                    title="جابجایی نوبت"
                                                                                                    onClick={() =>
                                                                                                        setSwapModal({
                                                                                                            date: day.date,
                                                                                                            dayLabel: day.dayLabel,
                                                                                                            fromStationId: st.id,
                                                                                                            username: u,
                                                                                                            toStationId: st.id,
                                                                                                            swapWithUsername: '',
                                                                                                        })
                                                                                                    }
                                                                                                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 transition-opacity print:hidden"
                                                                                                >
                                                                                                    <ArrowLeftRight className="w-3 h-3" />
                                                                                                </button>
                                                                                            )}
                                                                                        </div>
                                                                                    );
                                                                                })}
                                                                            </div>
                                                                        )}
                                                                    </td>
                                                                );
                                                            })}
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* ===================== TAB 2: FAIRNESS & METRICS ===================== */}
                    {tab === 'fairness' && (
                        <div className="space-y-6">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setFairnessScope('active')}
                                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                                            fairnessScope === 'active'
                                                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400'
                                        }`}
                                    >
                                        برنامه فعلی
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setFairnessScope('cumulative')}
                                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                                            fairnessScope === 'cumulative'
                                                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                                                : 'text-slate-600 dark:text-slate-400'
                                        }`}
                                    >
                                        تجمعی تمام دوره‌ها
                                    </button>
                                </div>

                                <div className="text-sm text-slate-700 dark:text-slate-200 tabular-nums">
                                    شاخص عدالت توزیع:{' '}
                                    <strong className="text-emerald-600 dark:text-emerald-400">
                                        {fairnessScore.toLocaleString('fa-IR')}٪
                                    </strong>
                                    <span className="text-xs text-slate-400 mr-2">(۱۰۰٪ = توزیع کاملاً برابر)</span>
                                </div>
                            </div>

                            {fairnessChartData.length > 0 && (
                                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
                                        امتیاز وزنی دسترسی به مشتری حضوری بین اعضا
                                    </h3>
                                    <div className="h-64">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <BarChart data={fairnessChartData} margin={{ top: 8, right: 8, left: -12, bottom: 24 }}>
                                                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                                                <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-18} textAnchor="end" height={48} />
                                                <YAxis tick={{ fontSize: 11 }} />
                                                <Tooltip
                                                    formatter={(v: any, name: any) => [
                                                        Number(v).toLocaleString('fa-IR'),
                                                        name === 'score' ? 'امتیاز وزنی' : 'تعداد نوبت',
                                                    ]}
                                                />
                                                <Bar dataKey="score" fill="#0284c7" radius={[4, 4, 0, 0]} />
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>
                                </div>
                            )}

                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                                <div className="overflow-x-auto">
                                    <table className="w-full text-right text-xs">
                                        <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                            <tr>
                                                <th className="px-4 py-3 font-medium">نام عضو</th>
                                                <th className="px-3 py-3 font-medium whitespace-nowrap">کل نوبت‌ها</th>
                                                {fairnessStations.map((st) => (
                                                    <th key={st.id} className="px-3 py-3 font-medium whitespace-nowrap">
                                                        {st.title}
                                                        <span className="text-[10px] text-slate-400 mr-1">
                                                            (وزن {st.priorityWeight.toLocaleString('fa-IR')})
                                                        </span>
                                                    </th>
                                                ))}
                                                <th className="px-4 py-3 font-medium whitespace-nowrap">امتیاز وزنی</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                            {fairnessRows.length === 0 ? (
                                                <tr>
                                                    <td
                                                        colSpan={fairnessStations.length + 3}
                                                        className="px-4 py-10 text-center text-slate-500 dark:text-slate-400"
                                                    >
                                                        داده‌ای برای نمایش آمار عدالت ثبت نشده است.
                                                    </td>
                                                </tr>
                                            ) : (
                                                fairnessRows.map((m) => {
                                                    const isMe = m.username.toLowerCase() === myUsername.toLowerCase();
                                                    return (
                                                        <tr
                                                            key={m.username}
                                                            className={
                                                                isMe
                                                                    ? 'bg-sky-50/50 dark:bg-sky-950/20'
                                                                    : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                                                            }
                                                        >
                                                            <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                                {m.fullName}
                                                                {isMe && <span className="text-sky-600 dark:text-sky-400 text-[11px] mr-1">(شما)</span>}
                                                            </td>
                                                            <td className="px-3 py-2.5 tabular-nums">
                                                                {m.totalShifts.toLocaleString('fa-IR')}
                                                            </td>
                                                            {fairnessStations.map((st) => (
                                                                <td key={st.id} className="px-3 py-2.5 tabular-nums text-slate-700 dark:text-slate-300">
                                                                    {(m.byStation[st.id] || 0).toLocaleString('fa-IR')}
                                                                </td>
                                                            ))}
                                                            <td className="px-4 py-2.5 tabular-nums font-bold text-slate-900 dark:text-white">
                                                                {m.weightedScore.toLocaleString('fa-IR')}
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ===================== TAB 3: HISTORY ===================== */}
                    {tab === 'history' && (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                            {data.draws.length === 0 ? (
                                <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                                    هنوز قرعه‌کشی ثبت نشده است.
                                </div>
                            ) : (
                                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {data.draws.map((d) => (
                                        <div
                                            key={d.id}
                                            className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                                        >
                                            <div className="min-w-0">
                                                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                                    {d.title}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                                    <span className="font-mono">{d.drawCode}</span>
                                                    <span aria-hidden="true">·</span>
                                                    <span>{MODE_META[d.mode]?.label || d.mode}</span>
                                                    <span aria-hidden="true">·</span>
                                                    <span>عدالت {d.fairnessScore.toLocaleString('fa-IR')}٪</span>
                                                    <span aria-hidden="true">·</span>
                                                    <span>{d.assignments.length.toLocaleString('fa-IR')} روز فعال</span>
                                                    {d.createdByName && (
                                                        <>
                                                            <span aria-hidden="true">·</span>
                                                            <span>توسط {d.createdByName}</span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setSelectedDrawId(d.id);
                                                        setTab('schedule');
                                                    }}
                                                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                                                >
                                                    مشاهده جدول
                                                </button>
                                                {data.canManage && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteDraw(d.id)}
                                                        className="p-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                                        title="حذف برنامه"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* ===================== TAB 4: MANAGE STATIONS & RUN DRAW ===================== */}
                    {tab === 'manage' && data.canManage && (
                        <div className="space-y-6">
                            {/* Stations Configuration */}
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                            محل‌های استقرار، ظرفیت و امتیاز اهمیت
                                        </h2>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                            برای هر محل می‌توانید ظرفیت روزانه پیش‌فرض، وزن اهمیت و استثنای ظرفیت در روزهای خاص هفته را تنظیم کنید.
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={addNewStation}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                                        >
                                            <Plus className="w-3.5 h-3.5" />
                                            افزودن محل
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleSaveStations}
                                            disabled={savingStations}
                                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-sky-600 text-white hover:bg-slate-800 disabled:opacity-50"
                                        >
                                            <Save className="w-3.5 h-3.5" />
                                            {savingStations ? 'در حال ذخیره...' : 'ذخیره محل‌ها'}
                                        </button>
                                    </div>
                                </div>

                                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                                    {draftStations.map((st, idx) => (
                                        <div key={st.id} className="py-4 space-y-3">
                                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                                                <div className="md:col-span-3">
                                                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                                        نام محل
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={st.title}
                                                        onChange={(e) => updateStationField(idx, { title: e.target.value })}
                                                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                                    />
                                                </div>
                                                <div className="md:col-span-3">
                                                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                                        سطح مشتری حضوری
                                                    </label>
                                                    <input
                                                        type="text"
                                                        value={st.customerLevel}
                                                        onChange={(e) => updateStationField(idx, { customerLevel: e.target.value })}
                                                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                                    />
                                                </div>
                                                <div className="md:col-span-2">
                                                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                                        ظرفیت روزانه (نفر)
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        max={30}
                                                        value={st.capacity}
                                                        onChange={(e) => updateStationField(idx, { capacity: Number(e.target.value) })}
                                                        className="w-full px-3 py-2 text-xs tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                                    />
                                                </div>
                                                <div className="md:col-span-2">
                                                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                                        وزن اهمیت (۱ تا ۱۰)
                                                    </label>
                                                    <input
                                                        type="number"
                                                        min={1}
                                                        max={10}
                                                        value={st.priorityWeight}
                                                        onChange={(e) => updateStationField(idx, { priorityWeight: Number(e.target.value) })}
                                                        className="w-full px-3 py-2 text-xs tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                                    />
                                                </div>
                                                <div className="md:col-span-2 flex items-center gap-2">
                                                    <select
                                                        value={st.colorKey}
                                                        onChange={(e) => updateStationField(idx, { colorKey: e.target.value })}
                                                        className="flex-1 px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                                    >
                                                        {COLOR_OPTIONS.map((c) => (
                                                            <option key={c.key} value={c.key}>{c.label}</option>
                                                        ))}
                                                    </select>
                                                    <button
                                                        type="button"
                                                        onClick={() => removeStation(idx)}
                                                        className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                                                        title="حذف محل"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Per-weekday capacity override */}
                                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                                <span className="ml-1">استثنای ظرفیت در روزهای هفته (خالی = ظرفیت پیش‌فرض):</span>
                                                {WEEKDAYS.map((wd) => (
                                                    <label key={wd.idx} className="inline-flex items-center gap-1">
                                                        <span>{wd.short}:</span>
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            max={30}
                                                            placeholder={String(st.capacity)}
                                                            value={st.dailyCapacity?.[String(wd.idx)] ?? ''}
                                                            onChange={(e) => updateStationDailyCap(idx, wd.idx, e.target.value)}
                                                            className="w-12 px-1.5 py-1 text-center tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                                                        />
                                                    </label>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Rotation Mode & Participants */}
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                                <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                                    <div className="flex items-center justify-between gap-2">
                                        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                            نوع چرخش و قوانین قرعه‌کشی
                                        </h2>
                                        <button
                                            type="button"
                                            onClick={handleSaveSettings}
                                            disabled={savingSettings}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                                        >
                                            <Save className="w-3.5 h-3.5" />
                                            ذخیره تنظیمات
                                        </button>
                                    </div>

                                    <div className="space-y-2">
                                        {(Object.keys(MODE_META) as RotationMode[]).map((modeKey) => (
                                            <label
                                                key={modeKey}
                                                className={`block p-3 rounded-lg border cursor-pointer transition-colors ${
                                                    draftSettings.mode === modeKey
                                                        ? 'border-sky-500 bg-sky-50/50 dark:bg-sky-950/30'
                                                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                                }`}
                                            >
                                                <div className="flex items-center gap-2">
                                                    <input
                                                        type="radio"
                                                        name="rotation-mode"
                                                        checked={draftSettings.mode === modeKey}
                                                        onChange={() => setDraftSettings((p) => ({ ...p, mode: modeKey }))}
                                                    />
                                                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                                        {MODE_META[modeKey].label}
                                                    </span>
                                                </div>
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 mr-5">
                                                    {MODE_META[modeKey].desc}
                                                </p>
                                            </label>
                                        ))}
                                    </div>

                                    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                        <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                            روزهای فعال هفته
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {WEEKDAYS.map((wd) => {
                                                const active = draftSettings.activeDays.includes(wd.idx);
                                                return (
                                                    <button
                                                        key={wd.idx}
                                                        type="button"
                                                        onClick={() => toggleActiveDay(wd.idx)}
                                                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                                                            active
                                                                ? 'bg-slate-900 dark:bg-sky-600 text-white border-slate-900 dark:border-sky-600'
                                                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                                                        }`}
                                                    >
                                                        {wd.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                                        <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                                            <input
                                                type="checkbox"
                                                checked={draftSettings.noConsecutiveRepeat}
                                                onChange={(e) =>
                                                    setDraftSettings((p) => ({ ...p, noConsecutiveRepeat: e.target.checked }))
                                                }
                                            />
                                            جلوگیری از تکرار یک فرد در همان محل مهم در دو روز متوالی
                                        </label>
                                        <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                                            <input
                                                type="checkbox"
                                                checked={draftSettings.useHistoricalBalance}
                                                onChange={(e) =>
                                                    setDraftSettings((p) => ({ ...p, useHistoricalBalance: e.target.checked }))
                                                }
                                            />
                                            استفاده از سابقه قرعه‌کشی‌های قبلی برای عدالت بلندمدت
                                        </label>
                                    </div>
                                </div>

                                {/* Participants Selector */}
                                <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                            <Users className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                                            اعضای شرکت‌کننده
                                        </h2>
                                        <button
                                            type="button"
                                            onClick={() => setDraftSettings((p) => ({ ...p, participants: [] }))}
                                            className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline"
                                        >
                                            انتخاب همه
                                        </button>
                                    </div>
                                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                                        {data.staff.map((s) => (
                                            <label
                                                key={s.username}
                                                className="px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                            >
                                                <span className="flex items-center gap-2 text-slate-800 dark:text-slate-200">
                                                    <input
                                                        type="checkbox"
                                                        checked={isParticipantChecked(s.username)}
                                                        onChange={() => toggleParticipant(s.username)}
                                                    />
                                                    {s.fullName}
                                                </span>
                                                <span className="text-[11px] text-slate-400 font-mono">{s.username}</span>
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            {/* Run Draw Box */}
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                    اجرای قرعه‌کشی و انتشار برنامه جدید
                                </h2>
                                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                                    <div className="md:col-span-5">
                                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                            عنوان برنامه (اختیاری)
                                        </label>
                                        <input
                                            type="text"
                                            value={drawTitle}
                                            onChange={(e) => setDrawTitle(e.target.value)}
                                            placeholder="مثلاً: برنامه چرخشی هفته اول دی"
                                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 min-h-[40px]"
                                        />
                                    </div>
                                    <div className="md:col-span-2">
                                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                            تاریخ شروع (میلادی)
                                        </label>
                                        <input
                                            type="date"
                                            value={drawStartDate}
                                            onChange={(e) => setDrawStartDate(e.target.value)}
                                            className="w-full px-3 py-2 text-xs tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 min-h-[40px]"
                                        />
                                    </div>
                                    <div className="md:col-span-2">
                                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                                            مدت برنامه (روز)
                                        </label>
                                        <select
                                            value={drawDaysCount}
                                            onChange={(e) => setDrawDaysCount(Number(e.target.value))}
                                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 min-h-[40px]"
                                        >
                                            <option value={7}>۷ روز (۱ هفته)</option>
                                            <option value={14}>۱۴ روز (۲ هفته)</option>
                                            <option value={30}>۳۰ روز (۱ ماه)</option>
                                        </select>
                                    </div>
                                    <div className="md:col-span-3">
                                        <button
                                            type="button"
                                            onClick={handleRunDraw}
                                            disabled={runningDraw}
                                            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-slate-900 dark:bg-sky-600 text-white hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-50 min-h-[40px]"
                                        >
                                            <Shuffle className={`w-4 h-4 ${runningDraw ? 'animate-spin' : ''}`} />
                                            {runningDraw ? 'در حال قرعه‌کشی...' : 'اجرای قرعه‌کشی جدید'}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </>
            ) : null}

            {/* Manual Swap Modal */}
            {swapModal && currentDraw && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
                    onClick={() => setSwapModal(null)}
                >
                    <div
                        className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                جابجایی نوبت — {swapModal.dayLabel}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setSwapModal(null)}
                                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-300">
                            کاربر: <strong>{nameByUsername.get(swapModal.username) || swapModal.username}</strong>
                        </p>

                        <div className="space-y-3 text-xs">
                            <div>
                                <label className="block text-[11px] text-slate-500 mb-1">محل مقصد</label>
                                <select
                                    value={swapModal.toStationId}
                                    onChange={(e) =>
                                        setSwapModal({ ...swapModal, toStationId: e.target.value, swapWithUsername: '' })
                                    }
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                >
                                    {activeDrawStations.map((st) => (
                                        <option key={st.id} value={st.id}>{st.title}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-[11px] text-slate-500 mb-1">
                                    تعویض با عضو حاضر در محل مقصد (اختیاری)
                                </label>
                                <select
                                    value={swapModal.swapWithUsername}
                                    onChange={(e) => setSwapModal({ ...swapModal, swapWithUsername: e.target.value })}
                                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                >
                                    <option value="">انتقال بدون تعویض</option>
                                    {(
                                        currentDraw.assignments.find((a) => a.date === swapModal.date)?.slots[
                                            swapModal.toStationId
                                        ] || []
                                    )
                                        .filter((u) => u !== swapModal.username)
                                        .map((u) => (
                                            <option key={u} value={u}>
                                                {nameByUsername.get(u) || u}
                                            </option>
                                        ))}
                                </select>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setSwapModal(null)}
                                className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                            >
                                انصراف
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmSwap}
                                disabled={swapping}
                                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-sky-600 text-white hover:bg-slate-800 disabled:opacity-50"
                            >
                                {swapping ? 'در حال ثبت...' : 'ثبت جابجایی'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CounterRotationPage;

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    BellRing,
    CalendarClock,
    CheckCircle2,
    FileSpreadsheet,
    Loader2,
    PhoneCall,
    RefreshCw,
    Save,
    Send,
    ShieldAlert,
    Users,
} from 'lucide-react';
import { getStaffUsers } from '../../services/api';
import type { StaffUser } from '../../types';
import { DEFAULT_SYSTEM_ROLES } from '../../utils/roleDefinitions';
import {
    getSystemNotificationLogs,
    getSystemNotificationRules,
    sendPersonalizedInventoryList,
    sendPersonalizedPriceList,
    updateSystemNotificationRule,
    type NotificationChannelMode,
    type NotificationTargetMode,
    type SystemNotificationLogItem,
    type SystemNotificationRule,
} from '../../services/systemNotificationsClient';

interface SystemAlertsTabProps {
    onToast: (message: string, type: 'success' | 'error') => void;
}

const CATEGORY_LABELS: Record<string, string> = {
    hr: 'منابع انسانی و مرخصی',
    contracts: 'قراردادها، نامه بانکی و لیزینگ',
    announcements: 'اطلاعیه‌های داخلی',
    sales: 'سفارشات فروش خودرو',
    security: 'امنیت و بازیابی رمز',
    telephony: 'نظرسنجی و عذرخواهی تماس تلفنی',
    daily: 'ارسال روزانه خودکار',
};

const TARGET_MODE_LABELS: Record<NotificationTargetMode, string> = {
    admins: 'مدیران سیستم',
    all_staff: 'همه پرسنل دارای موبایل',
    event_owner: 'کاربر صاحب درخواست / سفارش',
    customer: 'مشتری تماس تلفنی',
    role: 'بر اساس سطح دسترسی / نقش',
    users: 'کاربران مشخص‌شده',
    mixed: 'ترکیبی (نقش + کاربران مشخص)',
};

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
    SENT: { label: 'ارسال شد', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800' },
    FAILED: { label: 'ناموفق', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800' },
    SKIPPED_DUPLICATE: { label: 'مسدود (تکراری)', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800' },
    SKIPPED_NO_PHONE: { label: 'فاقد شماره', cls: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
};

export const SystemAlertsTab: React.FC<SystemAlertsTabProps> = ({ onToast }) => {
    const [rules, setRules] = useState<SystemNotificationRule[]>([]);
    const [logs, setLogs] = useState<SystemNotificationLogItem[]>([]);
    const [staff, setStaff] = useState<StaffUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [savingKey, setSavingKey] = useState<string | null>(null);
    const [expandedKey, setExpandedKey] = useState<string | null>(null);

    // Personalized digest sender state
    const [digestUsers, setDigestUsers] = useState<string[]>([]);
    const [digestChannel, setDigestChannel] = useState<NotificationChannelMode>('bale');
    const [digestNote, setDigestNote] = useState('');
    const [digestCarFilter, setDigestCarFilter] = useState('');
    const [sendingDigest, setSendingDigest] = useState<'price' | 'inventory' | null>(null);

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [r, l, u] = await Promise.all([
                getSystemNotificationRules(),
                getSystemNotificationLogs().catch(() => []),
                getStaffUsers().catch(() => []),
            ]);
            setRules(r);
            setLogs(l);
            setStaff(Array.isArray(u) ? u : []);
        } catch (err) {
            onToast(err instanceof Error ? err.message : 'خطا در دریافت قوانین اطلاع‌رسانی سیستم', 'error');
        } finally {
            setLoading(false);
        }
    }, [onToast]);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const groupedRules = useMemo(() => {
        const groups = new Map<string, SystemNotificationRule[]>();
        for (const r of rules) {
            const cat = r.category || 'general';
            const list = groups.get(cat) || [];
            list.push(r);
            groups.set(cat, list);
        }
        return Array.from(groups.entries());
    }, [rules]);

    const patchLocalRule = (eventKey: string, patch: Partial<SystemNotificationRule>) => {
        setRules((prev) =>
            prev.map((r) => (r.event_key === eventKey ? { ...r, ...patch } : r))
        );
    };

    const toggleArrayItem = (arr: string[], item: string): string[] =>
        arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];

    const handleSaveRule = async (rule: SystemNotificationRule) => {
        setSavingKey(rule.event_key);
        try {
            const updated = await updateSystemNotificationRule(rule.event_key, rule);
            setRules((prev) => prev.map((r) => (r.event_key === rule.event_key ? updated : r)));
            onToast(`قانون «${rule.label}» ذخیره شد.`, 'success');
        } catch (err) {
            onToast(err instanceof Error ? err.message : 'خطا در ذخیره قانون', 'error');
        } finally {
            setSavingKey(null);
        }
    };

    const handleSendDigest = async (kind: 'price' | 'inventory') => {
        if (digestUsers.length === 0) {
            onToast('لطفاً حداقل یک کاربر برای ارسال انتخاب کنید.', 'error');
            return;
        }
        setSendingDigest(kind);
        try {
            const carNames = digestCarFilter
                .split(/[،,]+/)
                .map((x) => x.trim())
                .filter(Boolean);
            const res =
                kind === 'price'
                    ? await sendPersonalizedPriceList({
                          usernames: digestUsers,
                          channels: digestChannel,
                          customNote: digestNote.trim() || undefined,
                          carNames: carNames.length > 0 ? carNames : undefined,
                      })
                    : await sendPersonalizedInventoryList({
                          usernames: digestUsers,
                          channels: digestChannel,
                          customNote: digestNote.trim() || undefined,
                      });
            onToast(
                `ارسال انجام شد: ${res.sent} موفق، ${res.failed} ناموفق${res.noPhone ? `، ${res.noPhone} بدون شماره` : ''}.`,
                res.sent > 0 ? 'success' : 'error'
            );
            const nextLogs = await getSystemNotificationLogs().catch(() => logs);
            setLogs(nextLogs);
        } catch (err) {
            onToast(err instanceof Error ? err.message : 'خطا در ارسال لیست', 'error');
        } finally {
            setSendingDigest(null);
        }
    };

    if (loading) {
        return (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-12 flex justify-center items-center gap-2 text-slate-500">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span className="text-sm font-bold">در حال بارگذاری قوانین اطلاع‌رسانی سیستم...</span>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Personalized instant sender */}
            <section className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <div className="p-2.5 rounded-xl bg-emerald-600 text-white">
                            <FileSpreadsheet className="w-5 h-5" />
                        </div>
                        <div>
                            <h2 className="font-bold text-slate-800 dark:text-white text-base">
                                ارسال شخصی‌سازی‌شده لیست قیمت و لیست موجودی
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                انتخاب کاربران و ارسال فوری لیست قیمت یا بخشنامه موجودی از طریق بله یا پیامک
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={loadAll}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>بروزرسانی</span>
                    </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    <div className="space-y-2">
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                            انتخاب کاربران گیرنده ({digestUsers.length.toLocaleString('fa-IR')} نفر)
                        </label>
                        <div className="max-h-40 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-xl p-2 space-y-1 bg-slate-50/70 dark:bg-slate-900/40">
                            {staff.map((u) => {
                                const checked = digestUsers.includes(u.username);
                                return (
                                    <label
                                        key={u.username}
                                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-800 cursor-pointer text-xs"
                                    >
                                        <span className="flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={() => setDigestUsers((p) => toggleArrayItem(p, u.username))}
                                                className="accent-emerald-600 rounded"
                                            />
                                            <span className="font-bold text-slate-700 dark:text-slate-200">
                                                {u.fullName || u.username}
                                            </span>
                                        </span>
                                        <span className="text-[10px] font-mono text-slate-400" dir="ltr">
                                            {u.mobile || 'بی‌شماره'}
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                    </div>

                    <div className="space-y-3">
                        <div>
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                                کانال ارسال
                            </label>
                            <div className="grid grid-cols-3 gap-1.5">
                                {([
                                    { id: 'bale', label: 'بله' },
                                    { id: 'sms', label: 'پیامک' },
                                    { id: 'both', label: 'هر دو' },
                                ] as const).map((c) => (
                                    <button
                                        key={c.id}
                                        type="button"
                                        onClick={() => setDigestChannel(c.id)}
                                        className={`py-2 rounded-xl text-xs font-bold border ${
                                            digestChannel === c.id
                                                ? 'bg-sky-600 text-white border-sky-600'
                                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                        }`}
                                    >
                                        {c.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                                فیلتر نام خودرو برای لیست قیمت (اختیاری - با ویرگول)
                            </label>
                            <input
                                type="text"
                                value={digestCarFilter}
                                onChange={(e) => setDigestCarFilter(e.target.value)}
                                placeholder="مثال: دنا، تارا، پژو ۲۰۷"
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                            />
                        </div>
                    </div>

                    <div className="flex flex-col justify-between gap-3">
                        <div>
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                                پیام یا توضیح همراه (اختیاری)
                            </label>
                            <textarea
                                value={digestNote}
                                onChange={(e) => setDigestNote(e.target.value)}
                                rows={2}
                                placeholder="توضیح اختصاصی بالای لیست..."
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                disabled={sendingDigest !== null}
                                onClick={() => handleSendDigest('price')}
                                className="py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                            >
                                {sendingDigest === 'price' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                                <span>ارسال لیست قیمت</span>
                            </button>
                            <button
                                type="button"
                                disabled={sendingDigest !== null}
                                onClick={() => handleSendDigest('inventory')}
                                className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                            >
                                {sendingDigest === 'inventory' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                                <span>ارسال موجودی</span>
                            </button>
                        </div>
                    </div>
                </div>
            </section>

            {/* System-wide Rules */}
            {groupedRules.map(([cat, items]) => (
                <section
                    key={cat}
                    className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
                >
                    <header className="px-5 py-3.5 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-100 dark:border-slate-700 flex items-center gap-2">
                        {cat === 'telephony' ? (
                            <PhoneCall className="w-4 h-4 text-sky-600" />
                        ) : cat === 'daily' ? (
                            <CalendarClock className="w-4 h-4 text-emerald-600" />
                        ) : cat === 'security' ? (
                            <ShieldAlert className="w-4 h-4 text-amber-600" />
                        ) : (
                            <BellRing className="w-4 h-4 text-indigo-600" />
                        )}
                        <h3 className="font-bold text-sm text-slate-800 dark:text-white">
                            {CATEGORY_LABELS[cat] || cat}
                        </h3>
                    </header>

                    <div className="divide-y divide-slate-100 dark:divide-slate-700/60">
                        {items.map((rule) => {
                            const isOpen = expandedKey === rule.event_key;
                            const isDaily = rule.category === 'daily';
                            const isTelephony = rule.category === 'telephony';

                            return (
                                <div key={rule.event_key} className="p-4 space-y-3">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                        <div className="flex items-center gap-3">
                                            <label className="relative inline-flex items-center cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={rule.enabled}
                                                    onChange={(e) =>
                                                        patchLocalRule(rule.event_key, { enabled: e.target.checked })
                                                    }
                                                    className="sr-only peer"
                                                />
                                                <div className="w-10 h-5 bg-slate-300 dark:bg-slate-600 rounded-full peer peer-checked:bg-emerald-600 after:content-[''] after:absolute after:top-0.5 after:right-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:-translate-x-5" />
                                            </label>
                                            <div>
                                                <p className="font-bold text-sm text-slate-800 dark:text-white">
                                                    {rule.label}
                                                </p>
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                    گیرنده: {TARGET_MODE_LABELS[rule.target_mode]} • کانال:{' '}
                                                    {rule.channels === 'both' ? 'بله و پیامک' : rule.channels === 'sms' ? 'پیامک' : 'بله'}
                                                    {isDaily && rule.schedule_time ? ` • ساعت ${rule.schedule_time}` : ''}
                                                    {isTelephony ? ` • جلوگیری از تکرار: ${rule.survey_cooldown_days} روز` : ''}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setExpandedKey(isOpen ? null : rule.event_key)}
                                                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
                                            >
                                                {isOpen ? 'بستن تنظیمات' : 'ویرایش'}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={savingKey === rule.event_key}
                                                onClick={() => handleSaveRule(rule)}
                                                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white text-xs font-bold flex items-center gap-1.5"
                                            >
                                                {savingKey === rule.event_key ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : (
                                                    <Save className="w-3.5 h-3.5" />
                                                )}
                                                <span>ذخیره</span>
                                            </button>
                                        </div>
                                    </div>

                                    {isOpen && (
                                        <div className="pt-3 border-t border-slate-100 dark:border-slate-700/70 grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="space-y-3">
                                                <div>
                                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                                                        کانال ارسال
                                                    </label>
                                                    <div className="grid grid-cols-3 gap-1.5">
                                                        {([
                                                            { id: 'bale', label: 'فقط بله' },
                                                            { id: 'sms', label: 'فقط پیامک' },
                                                            { id: 'both', label: 'هر دو' },
                                                        ] as const).map((c) => (
                                                            <button
                                                                key={c.id}
                                                                type="button"
                                                                onClick={() =>
                                                                    patchLocalRule(rule.event_key, { channels: c.id })
                                                                }
                                                                className={`py-2 rounded-xl text-xs font-bold border ${
                                                                    rule.channels === c.id
                                                                        ? 'bg-sky-600 text-white border-sky-600'
                                                                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                                                }`}
                                                            >
                                                                {c.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>

                                                {!isTelephony && (
                                                    <div>
                                                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                                                            جامعه هدف / گیرندگان
                                                        </label>
                                                        <select
                                                            value={rule.target_mode}
                                                            onChange={(e) =>
                                                                patchLocalRule(rule.event_key, {
                                                                    target_mode: e.target.value as NotificationTargetMode,
                                                                })
                                                            }
                                                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                                                        >
                                                            {(Object.keys(TARGET_MODE_LABELS) as NotificationTargetMode[])
                                                                .filter((k) => k !== 'customer')
                                                                .map((k) => (
                                                                    <option key={k} value={k}>
                                                                        {TARGET_MODE_LABELS[k]}
                                                                    </option>
                                                                ))}
                                                        </select>
                                                    </div>
                                                )}

                                                {isDaily && (
                                                    <div>
                                                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                                                            ساعت ارسال روزانه (به وقت تهران - HH:mm)
                                                        </label>
                                                        <input
                                                            type="time"
                                                            value={rule.schedule_time || '09:30'}
                                                            onChange={(e) =>
                                                                patchLocalRule(rule.event_key, {
                                                                    schedule_time: e.target.value,
                                                                })
                                                            }
                                                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                                                            dir="ltr"
                                                        />
                                                    </div>
                                                )}

                                                {isTelephony && (
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                        <div>
                                                            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                                                                فاصله مجاز جلوگیری از تکرار (روز)
                                                            </label>
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                max={365}
                                                                value={rule.survey_cooldown_days}
                                                                onChange={(e) =>
                                                                    patchLocalRule(rule.event_key, {
                                                                        survey_cooldown_days: Math.max(0, Number(e.target.value || 0)),
                                                                    })
                                                                }
                                                                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                                                                dir="ltr"
                                                            />
                                                        </div>
                                                        {rule.event_key === 'call_answered_survey' && (
                                                            <div>
                                                                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                                                                    لینک فرم نظرسنجی
                                                                </label>
                                                                <input
                                                                    type="url"
                                                                    value={rule.survey_url || ''}
                                                                    onChange={(e) =>
                                                                        patchLocalRule(rule.event_key, {
                                                                            survey_url: e.target.value,
                                                                        })
                                                                    }
                                                                    placeholder="https://..."
                                                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                                                                    dir="ltr"
                                                                />
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                {(rule.target_mode === 'role' || rule.target_mode === 'mixed') && (
                                                    <div>
                                                        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                                                            انتخاب نقش‌های هدف
                                                        </label>
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {DEFAULT_SYSTEM_ROLES.map((role) => {
                                                                const active = rule.target_roles.includes(role.id);
                                                                return (
                                                                    <button
                                                                        key={role.id}
                                                                        type="button"
                                                                        onClick={() =>
                                                                            patchLocalRule(rule.event_key, {
                                                                                target_roles: toggleArrayItem(rule.target_roles, role.id),
                                                                            })
                                                                        }
                                                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                                                                            active
                                                                                ? 'bg-indigo-600 text-white border-indigo-600'
                                                                                : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                                                        }`}
                                                                    >
                                                                        {role.name}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            <div className="space-y-3">
                                                <div>
                                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                                                        متن پیام
                                                    </label>
                                                    <textarea
                                                        rows={4}
                                                        value={rule.template}
                                                        onChange={(e) =>
                                                            patchLocalRule(rule.event_key, { template: e.target.value })
                                                        }
                                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs leading-relaxed"
                                                    />
                                                </div>

                                                {(rule.target_mode === 'users' || rule.target_mode === 'mixed') && (
                                                    <div>
                                                        <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                                                            <Users className="w-3.5 h-3.5" />
                                                            <span>انتخاب کاربران مشخص ({rule.target_usernames.length})</span>
                                                        </label>
                                                        <div className="max-h-32 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-xl p-2 grid grid-cols-1 sm:grid-cols-2 gap-1 bg-slate-50/70 dark:bg-slate-900/40">
                                                            {staff.map((u) => (
                                                                <label
                                                                    key={u.username}
                                                                    className="flex items-center gap-1.5 text-xs cursor-pointer"
                                                                >
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={rule.target_usernames.includes(u.username)}
                                                                        onChange={() =>
                                                                            patchLocalRule(rule.event_key, {
                                                                                target_usernames: toggleArrayItem(
                                                                                    rule.target_usernames,
                                                                                    u.username
                                                                                ),
                                                                            })
                                                                        }
                                                                        className="accent-indigo-600"
                                                                    />
                                                                    <span className="truncate">{u.fullName || u.username}</span>
                                                                </label>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </section>
            ))}

            {/* Recent System Dispatch Log */}
            <section className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <header className="px-5 py-3.5 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-100 dark:border-slate-700 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <h3 className="font-bold text-sm text-slate-800 dark:text-white">
                        تاریخچه اطلاع‌رسانی‌های خودکار سیستم
                    </h3>
                </header>
                {logs.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                        هنوز رویداد اطلاع‌رسانی خودکاری ثبت نشده است.
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs text-right">
                            <thead className="bg-slate-50 dark:bg-slate-900/40 text-slate-500">
                                <tr>
                                    <th className="px-4 py-2.5">رویداد</th>
                                    <th className="px-4 py-2.5">کانال</th>
                                    <th className="px-4 py-2.5">گیرنده</th>
                                    <th className="px-4 py-2.5">وضعیت</th>
                                    <th className="px-4 py-2.5">زمان</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                                {logs.slice(0, 40).map((log) => {
                                    const badge = STATUS_BADGE[log.status] || {
                                        label: log.status,
                                        cls: 'bg-slate-100 text-slate-700 border-slate-200',
                                    };
                                    return (
                                        <tr key={log.id}>
                                            <td className="px-4 py-2.5 font-mono text-[11px]">{log.event_key}</td>
                                            <td className="px-4 py-2.5">{log.channel}</td>
                                            <td className="px-4 py-2.5">
                                                {log.recipient_name || '—'}{' '}
                                                {log.recipient_phone ? (
                                                    <span className="font-mono text-slate-400 text-[10px]" dir="ltr">
                                                        ({log.recipient_phone})
                                                    </span>
                                                ) : null}
                                            </td>
                                            <td className="px-4 py-2.5">
                                                <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-bold ${badge.cls}`}>
                                                    {badge.label}
                                                </span>
                                                {log.error_message && (
                                                    <span className="block text-[10px] text-rose-500 mt-0.5">
                                                        {log.error_message}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-2.5 text-slate-400">
                                                {new Date(log.created_at).toLocaleString('fa-IR')}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </div>
    );
};

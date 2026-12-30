import React, { useState } from 'react';
import {
    createMessagingRule,
    deleteMessagingRule,
    previewDraftRule,
    previewSavedRule,
    runMessagingRule,
    updateMessagingRule,
    type DirectoryRecipient,
    type MessagingConfigPublic,
    type MessagingRule,
    type RuleCondition
} from '../../services/messagingClient';
import {
    Play,
    Plus,
    Trash2,
    Edit3,
    Eye,
    Loader2,
    CheckCircle2,
    ToggleLeft,
    ToggleRight,
    Users,
    UserCheck,
    SlidersHorizontal,
    X,
    Sparkles
} from 'lucide-react';

interface RulesBuilderTabProps {
    rules: MessagingRule[];
    config: MessagingConfigPublic | null;
    onRefresh: () => Promise<void>;
    onToast: (message: string, type: 'success' | 'error') => void;
}

const CUSTOMER_FIELDS = [
    { value: 'status', label: 'وضعیت مشتری/لید' },
    { value: 'car_model', label: 'مدل خودرو' },
    { value: 'source', label: 'منبع جذب / کانال' },
    { value: 'city', label: 'شهر / استان' },
    { value: 'sales_agent', label: 'کارشناس فروش' },
    { value: 'full_name', label: 'نام مشتری' },
    { value: 'created_days_ago', label: 'تعداد روز گذشته از ثبت' },
    { value: 'follow_up_overdue', label: 'سررسید پیگیری گذشته باشد' },
    { value: 'custom_text_search', label: 'جستجوی آزاد در مشخصات' }
];

const STAFF_FIELDS = [
    { value: 'permission_level', label: 'سطح دسترسی عددی' },
    { value: 'is_admin', label: 'ادمین بودن (1 یا 0)' },
    { value: 'full_name', label: 'نام پرسنل' },
    { value: 'username', label: 'نام کاربری' },
    { value: 'birth_month', label: 'ماه تولد (1 تا 12)' }
];

const CUSTOM_FIELDS = [{ value: 'custom_phones', label: 'لیست شماره‌ها (جدا شده با خط یا ویرگول)' }];

const OPERATORS: { value: RuleCondition['operator']; label: string }[] = [
    { value: 'contains', label: 'شامل باشد' },
    { value: 'equals', label: 'برابر باشد با' },
    { value: 'not_equals', label: 'برابر نباشد با' },
    { value: 'in', label: 'یکی از مقادیر (با ویرگول)' },
    { value: 'gte', label: 'بزرگ‌تر یا مساوی' },
    { value: 'lte', label: 'کوچک‌تر یا مساوی' },
    { value: 'is_true', label: 'برقرار / صحیح باشد' }
];

const TEMPLATE_VARS = [
    { tag: '{fullName}', label: 'نام کامل' },
    { tag: '{phone}', label: 'شماره موبایل' },
    { tag: '{carModel}', label: 'مدل خودرو' },
    { tag: '{status}', label: 'وضعیت' },
    { tag: '{date}', label: 'تاریخ امروز' }
];

const emptyDraft = (defaultBotId: number | null) => ({
    id: '' as string,
    name: '',
    description: '',
    enabled: true,
    audience: 'crm_customers' as 'crm_customers' | 'staff' | 'custom',
    channel: 'bale' as 'bale' | 'sms' | 'both',
    baleBotId: defaultBotId as number | null,
    triggerType: 'manual' as 'manual' | 'event' | 'scheduled',
    eventName: '',
    conditions: [{ field: 'status', operator: 'contains' as RuleCondition['operator'], value: '' }] as RuleCondition[],
    messageTemplate: 'سلام {fullName} گرامی،\nجهت پیگیری درخواست خودروی {carModel} در خدمت شما هستیم.'
});

const formatFaDate = (raw?: string | null) => {
    if (!raw) return 'هنوز اجرا نشده';
    const d = new Date(raw);
    if (!Number.isFinite(d.getTime())) return '—';
    try {
        return new Intl.DateTimeFormat('fa-IR', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        }).format(d);
    } catch {
        return raw;
    }
};

export const RulesBuilderTab: React.FC<RulesBuilderTabProps> = ({
    rules,
    config,
    onRefresh,
    onToast
}) => {
    const [isEditorOpen, setIsEditorOpen] = useState(false);
    const [draft, setDraft] = useState(() => emptyDraft(config?.safirBotId || null));
    const [saving, setSaving] = useState(false);
    const [runningId, setRunningId] = useState<string | null>(null);
    const [previewResult, setPreviewResult] = useState<{
        title: string;
        count: number;
        sample: DirectoryRecipient[];
    } | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

    const fieldOptions =
        draft.audience === 'staff'
            ? STAFF_FIELDS
            : draft.audience === 'custom'
              ? CUSTOM_FIELDS
              : CUSTOMER_FIELDS;

    const openNewRule = () => {
        setDraft(emptyDraft(config?.safirBotId || null));
        setPreviewResult(null);
        setIsEditorOpen(true);
    };

    const openEditRule = (rule: MessagingRule) => {
        setDraft({
            id: rule.id,
            name: rule.name,
            description: rule.description || '',
            enabled: rule.enabled,
            audience: rule.audience,
            channel: rule.channel,
            baleBotId: rule.baleBotId,
            triggerType: rule.triggerType,
            eventName: rule.eventName || '',
            conditions: rule.conditions.length > 0 ? rule.conditions : [],
            messageTemplate: rule.messageTemplate
        });
        setPreviewResult(null);
        setIsEditorOpen(true);
    };

    const handleAudienceChange = (nextAudience: 'crm_customers' | 'staff' | 'custom') => {
        const defaultField =
            nextAudience === 'staff'
                ? 'permission_level'
                : nextAudience === 'custom'
                  ? 'custom_phones'
                  : 'status';
        setDraft((prev) => ({
            ...prev,
            audience: nextAudience,
            conditions: [{ field: defaultField, operator: nextAudience === 'custom' ? 'in' : 'contains', value: '' }]
        }));
    };

    const updateCondition = (index: number, patch: Partial<RuleCondition>) => {
        setDraft((prev) => ({
            ...prev,
            conditions: prev.conditions.map((c, i) => (i === index ? { ...c, ...patch } : c))
        }));
    };

    const addCondition = () => {
        const defaultField = fieldOptions[0]?.value || 'status';
        setDraft((prev) => ({
            ...prev,
            conditions: [...prev.conditions, { field: defaultField, operator: 'contains', value: '' }]
        }));
    };

    const removeCondition = (index: number) => {
        setDraft((prev) => ({
            ...prev,
            conditions: prev.conditions.filter((_, i) => i !== index)
        }));
    };

    const handlePreviewDraft = async () => {
        try {
            setPreviewLoading(true);
            const res = await previewDraftRule({
                audience: draft.audience,
                conditions: draft.conditions.filter((c) => c.operator === 'is_true' || c.value.trim() !== ''),
                messageTemplate: draft.messageTemplate
            });
            setPreviewResult({
                title: `پیش‌نمایش مخاطبین مطابق شرط «${draft.name || 'قانون جدید'}»`,
                count: res.count,
                sample: res.sample
            });
        } catch (err: any) {
            onToast(err?.message || 'خطا در پیش‌نمایش مخاطبین', 'error');
        } finally {
            setPreviewLoading(false);
        }
    };

    const handlePreviewSaved = async (rule: MessagingRule) => {
        try {
            setPreviewLoading(true);
            const res = await previewSavedRule(rule.id);
            setPreviewResult({
                title: `مخاطبین مطابق قانون «${rule.name}»`,
                count: res.count,
                sample: res.sample
            });
        } catch (err: any) {
            onToast(err?.message || 'خطا در پیش‌نمایش قانون', 'error');
        } finally {
            setPreviewLoading(false);
        }
    };

    const handleSave = async () => {
        if (!draft.name.trim() || !draft.messageTemplate.trim()) {
            onToast('نام قانون و متن قالب پیام الزامی است.', 'error');
            return;
        }
        try {
            setSaving(true);
            const cleanConditions = draft.conditions.filter(
                (c) => c.operator === 'is_true' || c.value.trim() !== ''
            );
            const payload = {
                name: draft.name.trim(),
                description: draft.description.trim(),
                enabled: draft.enabled,
                audience: draft.audience,
                channel: draft.channel,
                baleBotId: draft.baleBotId || null,
                triggerType: draft.triggerType,
                eventName: draft.eventName.trim(),
                conditions: cleanConditions,
                messageTemplate: draft.messageTemplate.trim()
            };
            if (draft.id) {
                await updateMessagingRule(draft.id, payload);
                onToast('قانون ارسال پیام بروزرسانی شد.', 'success');
            } else {
                await createMessagingRule(payload);
                onToast('قانون جدید با موفقیت ذخیره شد.', 'success');
            }
            setIsEditorOpen(false);
            await onRefresh();
        } catch (err: any) {
            onToast(err?.message || 'خطا در ذخیره قانون', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleToggleEnabled = async (rule: MessagingRule) => {
        try {
            await updateMessagingRule(rule.id, { enabled: !rule.enabled });
            await onRefresh();
            onToast(rule.enabled ? 'قانون غیرفعال شد.' : 'قانون فعال شد.', 'success');
        } catch (err: any) {
            onToast(err?.message || 'خطا در تغییر وضعیت قانون', 'error');
        }
    };

    const handleRunNow = async (rule: MessagingRule) => {
        try {
            setRunningId(rule.id);
            const res = await runMessagingRule(rule.id);
            onToast(
                `اجرای قانون انجام شد: ${res.matchedCount} مخاطب منطبق، ${res.sent} ارسال موفق، ${res.failed} ناموفق.`,
                res.failed > 0 && res.sent === 0 ? 'error' : 'success'
            );
            await onRefresh();
        } catch (err: any) {
            onToast(err?.message || 'خطا در اجرای قانون', 'error');
        } finally {
            setRunningId(null);
        }
    };

    const handleDelete = async (id: string) => {
        try {
            await deleteMessagingRule(id);
            setConfirmDeleteId(null);
            await onRefresh();
            onToast('قانون حذف شد.', 'success');
        } catch (err: any) {
            onToast(err?.message || 'خطا در حذف قانون', 'error');
        }
    };

    return (
        <div className="space-y-4">
            {/* Header Bar */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                        <SlidersHorizontal className="w-4 h-4 text-indigo-600" />
                        <span>قوانین و شرط‌های ارسال هوشمند پیام (پرسنل و مشتریان CRM)</span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        برای مشتریان CRM یا پرسنل سیستم شرط تعریف کنید، مخاطبین منطبق را پیش‌نمایش ببینید و از طریق بله، پیامک یا هر دو ارسال نمایید.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={openNewRule}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black cursor-pointer shadow-xs"
                >
                    <Plus className="w-4 h-4" />
                    <span>ساخت قانون شرطی جدید</span>
                </button>
            </div>

            {/* Rules List */}
            {rules.length === 0 ? (
                <div className="bg-white dark:bg-slate-800 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 p-10 text-center space-y-2">
                    <Sparkles className="w-8 h-8 text-indigo-400 mx-auto" />
                    <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                        هنوز قانون شرطی تعریف نشده است
                    </div>
                    <p className="text-xs text-slate-500">
                        روی «ساخت قانون شرطی جدید» بزنید تا برای مشتریان یا پرسنل بر اساس وضعیت، خودرو، سطح دسترسی یا تاریخ شرط بسازید.
                    </p>
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {rules.map((rule) => (
                        <div
                            key={rule.id}
                            className={`bg-white dark:bg-slate-800 rounded-2xl border p-4 space-y-3 transition-all ${
                                rule.enabled
                                    ? 'border-slate-200 dark:border-slate-700'
                                    : 'border-slate-200/60 dark:border-slate-800 opacity-75'
                            }`}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">
                                            {rule.name}
                                        </h4>
                                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
                                            {rule.audience === 'staff' ? (
                                                <>
                                                    <UserCheck className="w-3 h-3 text-emerald-600" />
                                                    پرسنل
                                                </>
                                            ) : rule.audience === 'custom' ? (
                                                'لیست دلخواه'
                                            ) : (
                                                <>
                                                    <Users className="w-3 h-3 text-sky-600" />
                                                    مشتریان CRM
                                                </>
                                            )}
                                        </span>
                                        <span
                                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                                                rule.channel === 'bale'
                                                    ? 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300'
                                                    : rule.channel === 'sms'
                                                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                                                      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                            }`}
                                        >
                                            {rule.channel === 'bale'
                                                ? 'پیام‌رسان بله'
                                                : rule.channel === 'sms'
                                                  ? 'پیامک'
                                                  : 'بله + پیامک'}
                                        </span>
                                    </div>
                                    {rule.description && (
                                        <p className="text-[11px] text-slate-500 mt-1">{rule.description}</p>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={() => void handleToggleEnabled(rule)}
                                    className="cursor-pointer shrink-0"
                                    title={rule.enabled ? 'غیرفعال کردن' : 'فعال کردن'}
                                >
                                    {rule.enabled ? (
                                        <ToggleRight className="w-7 h-7 text-emerald-600" />
                                    ) : (
                                        <ToggleLeft className="w-7 h-7 text-slate-400" />
                                    )}
                                </button>
                            </div>

                            {/* Conditions Preview */}
                            <div className="flex flex-wrap gap-1.5 text-[11px]">
                                {rule.conditions.length === 0 ? (
                                    <span className="px-2 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300">
                                        بدون شرط (همه مخاطبین دارای شماره معتبر)
                                    </span>
                                ) : (
                                    rule.conditions.map((c, idx) => (
                                        <span
                                            key={idx}
                                            className="px-2 py-0.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium"
                                        >
                                            {c.field} {c.operator === 'is_true' ? '= صحیح' : `${c.operator} "${c.value}"`}
                                        </span>
                                    ))
                                )}
                            </div>

                            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700/60 text-xs text-slate-600 dark:text-slate-300 line-clamp-2 whitespace-pre-wrap">
                                {rule.messageTemplate}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-700 text-[11px] text-slate-500">
                                <div>
                                    آخرین اجرا: {formatFaDate(rule.lastRunAt)} ({rule.lastRunCount} نفر)
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => void handlePreviewSaved(rule)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                                    >
                                        <Eye className="w-3.5 h-3.5" />
                                        <span>پیش‌نمایش</span>
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!rule.enabled || runningId === rule.id}
                                        onClick={() => void handleRunNow(rule)}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer disabled:opacity-50"
                                    >
                                        {runningId === rule.id ? (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                            <Play className="w-3.5 h-3.5" />
                                        )}
                                        <span>اجرای قانون</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => openEditRule(rule)}
                                        className="p-1.5 rounded-xl text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-900/20 cursor-pointer"
                                        title="ویرایش قانون"
                                    >
                                        <Edit3 className="w-4 h-4" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(rule.id)}
                                        className="p-1.5 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 cursor-pointer"
                                        title="حذف قانون"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Rule Editor Modal */}
            {isEditorOpen && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
                    dir="rtl"
                    onClick={() => setIsEditorOpen(false)}
                >
                    <div
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                            <h3 className="text-sm font-black text-slate-900 dark:text-white">
                                {draft.id ? 'ویرایش قانون شرطی' : 'تعریف قانون شرطی هوشمند جدید'}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsEditorOpen(false)}
                                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-5 space-y-4 overflow-y-auto text-xs">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">نام قانون</label>
                                    <input
                                        type="text"
                                        value={draft.name}
                                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                                        placeholder="مثال: پیگیری لیدهای KMC بدون تماس"
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">توضیح کوتاه</label>
                                    <input
                                        type="text"
                                        value={draft.description}
                                        onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                                        placeholder="هدف این قانون..."
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">جامعه هدف</label>
                                    <select
                                        value={draft.audience}
                                        onChange={(e) =>
                                            handleAudienceChange(e.target.value as 'crm_customers' | 'staff' | 'custom')
                                        }
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
                                    >
                                        <option value="crm_customers">مشتریان CRM</option>
                                        <option value="staff">پرسنل سیستم</option>
                                        <option value="custom">لیست شماره دلخواه</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">کانال ارسال</label>
                                    <select
                                        value={draft.channel}
                                        onChange={(e) =>
                                            setDraft({ ...draft, channel: e.target.value as 'bale' | 'sms' | 'both' })
                                        }
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
                                    >
                                        <option value="bale">۱- پیام‌رسان بله (سفیر)</option>
                                        <option value="sms">۲- پنل پیامکی</option>
                                        <option value="both">هر دو (بله + پیامک)</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">شناسه ربات بله (اختیاری)</label>
                                    <input
                                        type="number"
                                        dir="ltr"
                                        value={draft.baleBotId || ''}
                                        onChange={(e) =>
                                            setDraft({ ...draft, baleBotId: e.target.value ? Number(e.target.value) : null })
                                        }
                                        placeholder={config?.safirBotId ? String(config.safirBotId) : 'bot_id'}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                                    />
                                </div>
                            </div>

                            {/* Conditions Builder */}
                            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                                <div className="flex items-center justify-between">
                                    <span className="font-black text-slate-800 dark:text-white">
                                        شرط‌های انتخاب مخاطب (همه شرط‌ها باید برقرار باشند)
                                    </span>
                                    {draft.audience !== 'custom' && (
                                        <button
                                            type="button"
                                            onClick={addCondition}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 font-bold cursor-pointer"
                                        >
                                            <Plus className="w-3.5 h-3.5" />
                                            <span>افزودن شرط</span>
                                        </button>
                                    )}
                                </div>

                                {draft.conditions.length === 0 && (
                                    <div className="text-[11px] text-slate-500">
                                        بدون شرط: پیام برای تمام مخاطبین دارای شماره موبایل معتبر ارسال می‌شود.
                                    </div>
                                )}

                                {draft.conditions.map((cond, idx) => (
                                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                        <select
                                            value={cond.field}
                                            onChange={(e) => updateCondition(idx, { field: e.target.value })}
                                            className="sm:col-span-4 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                                        >
                                            {fieldOptions.map((f) => (
                                                <option key={f.value} value={f.value}>
                                                    {f.label}
                                                </option>
                                            ))}
                                        </select>
                                        <select
                                            value={cond.operator}
                                            onChange={(e) =>
                                                updateCondition(idx, { operator: e.target.value as RuleCondition['operator'] })
                                            }
                                            className="sm:col-span-3 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                                        >
                                            {OPERATORS.map((op) => (
                                                <option key={op.value} value={op.value}>
                                                    {op.label}
                                                </option>
                                            ))}
                                        </select>
                                        {cond.operator !== 'is_true' ? (
                                            <input
                                                type="text"
                                                value={cond.value}
                                                onChange={(e) => updateCondition(idx, { value: e.target.value })}
                                                placeholder={draft.audience === 'custom' ? '0912..., 0933...' : 'مقدار شرط...'}
                                                className="sm:col-span-4 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                                            />
                                        ) : (
                                            <div className="sm:col-span-4 text-[11px] text-emerald-700 dark:text-emerald-300 font-bold px-2">
                                                شرط منطقی (صحیح)
                                            </div>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => removeCondition(idx)}
                                            className="sm:col-span-1 p-2 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 justify-self-center cursor-pointer"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    </div>
                                ))}
                            </div>

                            {/* Template & Variables */}
                            <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="font-bold text-slate-700 dark:text-slate-300">متن قالب پیام</label>
                                    <div className="flex flex-wrap gap-1">
                                        {TEMPLATE_VARS.map((v) => (
                                            <button
                                                key={v.tag}
                                                type="button"
                                                onClick={() =>
                                                    setDraft((prev) => ({
                                                        ...prev,
                                                        messageTemplate: `${prev.messageTemplate} ${v.tag}`
                                                    }))
                                                }
                                                className="px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[10.5px] font-bold cursor-pointer"
                                            >
                                                {v.label} ({v.tag})
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <textarea
                                    rows={4}
                                    value={draft.messageTemplate}
                                    onChange={(e) => setDraft({ ...draft, messageTemplate: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                                />
                            </div>
                        </div>

                        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-800/40">
                            <button
                                type="button"
                                onClick={() => void handlePreviewDraft()}
                                disabled={previewLoading}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                            >
                                {previewLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                                <span>بررسی و پیش‌نمایش مخاطبین</span>
                            </button>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setIsEditorOpen(false)}
                                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
                                >
                                    انصراف
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void handleSave()}
                                    disabled={saving}
                                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black cursor-pointer disabled:opacity-60"
                                >
                                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                    <span>ذخیره قانون</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Preview Results Modal */}
            {previewResult && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
                    dir="rtl"
                    onClick={() => setPreviewResult(null)}
                >
                    <div
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-xl shadow-2xl overflow-hidden max-h-[80vh] flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                            <div>
                                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                                    {previewResult.title}
                                </h4>
                                <p className="text-xs text-emerald-600 font-bold flex items-center gap-1 mt-0.5">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    تعداد کل مخاطبین منطبق: {previewResult.count} نفر
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setPreviewResult(null)}
                                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="p-4 space-y-2 overflow-y-auto text-xs">
                            {previewResult.sample.length === 0 ? (
                                <div className="text-center py-8 text-slate-400">
                                    هیچ مخاطبی با این شرط‌ها مطابقت ندارد.
                                </div>
                            ) : (
                                previewResult.sample.map((item, idx) => (
                                    <div
                                        key={`${item.id}-${idx}`}
                                        className="p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 space-y-1"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-bold text-slate-900 dark:text-white">{item.name}</span>
                                            <span className="font-mono text-slate-500" dir="ltr">
                                                {item.phone}
                                            </span>
                                        </div>
                                        {item.renderedPreview && (
                                            <p className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-pre-wrap pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                                                {item.renderedPreview}
                                            </p>
                                        )}
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Confirm Modal */}
            {confirmDeleteId && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
                    dir="rtl"
                    onClick={() => setConfirmDeleteId(null)}
                >
                    <div
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl p-5 max-w-sm w-full space-y-4 shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h4 className="text-sm font-black text-slate-900 dark:text-white">حذف قانون شرطی</h4>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                            آیا از حذف این قانون ارسال پیام اطمینان دارید؟
                        </p>
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                            >
                                انصراف
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleDelete(confirmDeleteId)}
                                className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-black cursor-pointer"
                            >
                                حذف قانون
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

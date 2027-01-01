import React, { useState, useEffect } from 'react';
import { User, LeadStatus, MyProfile, TelephonyCallLog, StaffUser } from '../types';
import { CloseIcon } from './icons/CloseIcon';
import {
    getTelephonyCallLogs,
    normalizeToTelephonyNumber,
    getStaffUsers,
    getCachedStaffUsers,
} from '../services/api';
import {
    extractResponderIdentifier,
    getResponderAliases,
    resolveTelephonyResponderName,
} from '../utils/customerCallAnalytics';
import {
    UserCheck,
    PlusCircle,
    AlertCircle,
    Headphones,
    PhoneCall,
    Clock,
    RefreshCw,
    PhoneIncoming,
    PhoneOutgoing,
    Phone,
    Copy,
    Check,
    ChevronDown,
    ChevronUp,
    FileText,
    MapPin,
    Car,
} from 'lucide-react';

interface UserModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (user: Omit<User, 'id'>) => void;
    user: User | null;
    loggedInUser: MyProfile | null;
}

const CAR_MODELS = [
    'JAC J4', 'JAC S3', 'JAC S5', 'BAC X3PRO', 'KMC T8', 'KMC T9', 'KMC A5',
    'KMC J7', 'KMC X5', 'KMC SR3', 'KMC EAGLE', 'KMC SHADOW', 'KMC SR6',
];

const PRESET_CRM_PERSONS = ['مبین غلامی', 'درسا محمدی', 'زهرا رستمی', 'علی حسینی'];

const QUICK_NOTE_TEMPLATES = [
    'پاسخ نداد — نیاز به تماس مجدد',
    'درخواست استعلام قیمت و شرایط فروش',
    'هماهنگی برای مراجعه حضوری',
    'نیاز به پیگیری مجدد با مشتری',
];

const LEAD_STATUS_OPTIONS: { value: LeadStatus; shortLabel: string; activeClass: string }[] = [
    {
        value: LeadStatus.NEW,
        shortLabel: 'جدید',
        activeClass: 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100',
    },
    {
        value: LeadStatus.CONTACTED,
        shortLabel: 'تماس گرفته شد',
        activeClass: 'bg-sky-600 text-white border-sky-600',
    },
    {
        value: LeadStatus.NEGOTIATION,
        shortLabel: 'در حال مذاکره',
        activeClass: 'bg-amber-600 text-white border-amber-600',
    },
    {
        value: LeadStatus.MEETING,
        shortLabel: 'جلسه حضوری',
        activeClass: 'bg-indigo-600 text-white border-indigo-600',
    },
    {
        value: LeadStatus.NO_ANSWER,
        shortLabel: 'پاسخ نداد',
        activeClass: 'bg-orange-600 text-white border-orange-600',
    },
    {
        value: LeadStatus.WON,
        shortLabel: 'موفق (خرید)',
        activeClass: 'bg-emerald-600 text-white border-emerald-600',
    },
    {
        value: LeadStatus.LOST,
        shortLabel: 'ناموفق',
        activeClass: 'bg-rose-600 text-white border-rose-600',
    },
];

const initialFormState: Omit<User, 'id'> = {
    FullName: '',
    Number: '',
    CarModel: CAR_MODELS[0],
    Province: '',
    City: '',
    Decription: '',
    reference: '',
    leadStatus: LeadStatus.NEW,
    IP: null,
    RegisterTime: new Date().toISOString(),
    LastAction: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    crmPerson: null,
    lastEditedBy: null,
    successful_calls: 0,
    total_calls: 0,
    last_successful_call: null,
};

const UserModal: React.FC<UserModalProps> = ({ isOpen, onClose, onSave, user, loggedInUser }) => {
    const [formState, setFormState] = useState(initialFormState);
    const [errors, setErrors] = useState<Record<string, string>>({});

    // crmPerson states (dropdown + custom input)
    const [selectedCrmPerson, setSelectedCrmPerson] = useState<string>('');
    const [customCrmPerson, setCustomCrmPerson] = useState<string>('');

    // UX helpers: mobile tab switcher, collapsible extra details, phone copy feedback
    const [mobileSection, setMobileSection] = useState<'form' | 'calls'>('form');
    const [isExtraOpen, setIsExtraOpen] = useState<boolean>(false);
    const [copiedPhone, setCopiedPhone] = useState<boolean>(false);

    // Telephony Call Logs States from VoIP Webhook
    const [telephonyLogs, setTelephonyLogs] = useState<TelephonyCallLog[]>([]);
    const [isLoadingTelephonyLogs, setIsLoadingTelephonyLogs] = useState(false);
    const [telephonyError, setTelephonyError] = useState<string | null>(null);
    const [callFilterTab, setCallFilterTab] = useState<'all' | 'new' | 'answered'>('all');
    const [staffUsers, setStaffUsers] = useState<StaffUser[]>(() => getCachedStaffUsers());

    const currentUserName =
        loggedInUser?.full_name ||
        (loggedInUser as any)?.FullName ||
        loggedInUser?.username ||
        'کاربر سیستم';

    const availableCrmPersons = React.useMemo(() => {
        const set = new Set(PRESET_CRM_PERSONS);
        if (currentUserName && currentUserName !== 'کاربر سیستم') {
            set.add(currentUserName);
        }
        return Array.from(set);
    }, [currentUserName]);

    const loadTelephonyLogs = async (phoneNumber?: string) => {
        const rawNum = phoneNumber !== undefined ? phoneNumber : (formState.Number || user?.Number || '');
        const normalized = normalizeToTelephonyNumber(rawNum);
        if (!normalized) {
            setTelephonyLogs([]);
            return;
        }

        setIsLoadingTelephonyLogs(true);
        setTelephonyError(null);
        try {
            const [logs, staffList] = await Promise.all([
                getTelephonyCallLogs(normalized),
                staffUsers.length === 0 ? getStaffUsers().catch(() => [] as StaffUser[]) : Promise.resolve(null),
            ]);
            if (Array.isArray(staffList) && staffList.length > 0) {
                setStaffUsers(staffList);
            }
            setTelephonyLogs(logs || []);

            if (logs && logs.length > 0) {
                const successfulCount = logs.filter(l => (Number(l.callDuration) || 0) > 5).length;
                const latestSuccess = logs.find(l => (Number(l.callDuration) || 0) > 5);

                setFormState(prev => ({
                    ...prev,
                    total_calls: logs.length,
                    successful_calls:
                        prev.successful_calls && prev.successful_calls > 0
                            ? prev.successful_calls
                            : successfulCount,
                    last_successful_call: prev.last_successful_call || latestSuccess?.callTime || null,
                }));
            }
        } catch (err: any) {
            console.warn('Failed to fetch telephony logs in UserModal:', err);
            setTelephonyError('خطا در دریافت سوابق تماس از سرور سانترال');
        } finally {
            setIsLoadingTelephonyLogs(false);
        }
    };

    const formatDisconnectionCause = (cause?: string) => {
        if (!cause) return 'پایان مکالمه';
        switch (cause.toUpperCase()) {
            case 'NORMAL_CLEARING':
                return 'پایان عادی';
            case 'NO_ANSWER':
                return 'عدم پاسخگویی';
            case 'ORIGINATOR_CANCEL':
                return 'قطع توسط تماس‌گیرنده';
            case 'CALL_REJECTED':
                return 'رد تماس';
            case 'USER_BUSY':
                return 'خط مشغول';
            default:
                return cause;
        }
    };

    useEffect(() => {
        if (user) {
            const localStatuses = JSON.parse(sessionStorage.getItem('crmStatuses') || '{}');
            const status = localStatuses[user.id] || user.leadStatus || LeadStatus.NEW;
            setFormState({ ...user, leadStatus: status });

            const person = user.crmPerson || '';
            if (person) {
                if (availableCrmPersons.includes(person)) {
                    setSelectedCrmPerson(person);
                    setCustomCrmPerson('');
                } else {
                    setSelectedCrmPerson('CUSTOM');
                    setCustomCrmPerson(person);
                }
            } else {
                setSelectedCrmPerson('');
                setCustomCrmPerson('');
            }

            // Expand extra details if any are already populated or editing
            setIsExtraOpen(Boolean(user.reference || user.Province || user.City));

            if (isOpen && user.Number) {
                loadTelephonyLogs(user.Number);
            }
        } else {
            setFormState({
                ...initialFormState,
                RegisterTime: new Date().toISOString(),
                LastAction: new Date().toISOString(),
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            });
            setSelectedCrmPerson(currentUserName || '');
            setCustomCrmPerson('');
            setTelephonyLogs([]);
            setIsExtraOpen(false);
        }
        setMobileSection('form');
        setCallFilterTab('all');
        setCopiedPhone(false);
        setErrors({});
    }, [user, isOpen, availableCrmPersons, currentUserName]);

    const handleChange = <T extends keyof Omit<User, 'id'>>(field: T, value: Omit<User, 'id'>[T]) => {
        setFormState(prevState => ({ ...prevState, [field]: value }));
        if (errors[field]) {
            setErrors(prevErrors => {
                const newErrors = { ...prevErrors };
                delete newErrors[field];
                return newErrors;
            });
        }
    };

    const handleAppendMySignature = (templateText?: string) => {
        const faDate = new Date().toLocaleDateString('fa-IR');
        const faTime = new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
        const prefix = `[یادداشت ${currentUserName} - ${faDate} ${faTime}]: `;
        const entry = templateText ? `${prefix}${templateText}` : prefix;
        setFormState(prev => ({
            ...prev,
            Decription: prev.Decription ? `${prev.Decription.trim()}\n${entry}` : entry,
        }));
    };

    const handleCopyPhone = async () => {
        const num = (formState.Number || '').trim();
        if (!num) return;
        try {
            await navigator.clipboard.writeText(num);
            setCopiedPhone(true);
            setTimeout(() => setCopiedPhone(false), 1800);
        } catch {
            // Clipboard may be unavailable in restricted contexts
        }
    };

    const formatCallDate = (dateStr?: string | null) => {
        if (!dateStr) return '-';
        try {
            return new Date(dateStr.replace(' ', 'T')).toLocaleString('fa-IR', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
            });
        } catch {
            return dateStr;
        }
    };

    const validate = (): boolean => {
        const newErrors: Record<string, string> = {};
        if (!formState.FullName?.trim()) newErrors.FullName = 'نام کامل مشتری الزامی است.';
        if (!formState.Number?.trim()) newErrors.Number = 'شماره تماس الزامی است.';
        else if (!/^\d{10,11}$/.test(formState.Number.trim())) newErrors.Number = 'شماره تماس باید ۱۰ یا ۱۱ رقم عددی باشد.';
        if (formState.leadStatus === LeadStatus.LOST) {
            if (!formState.failReason || !formState.failReason.trim()) {
                newErrors.failReason = 'لطفاً علت شکست معامله را انتخاب کنید.';
            }
        }
        setErrors(newErrors);
        if (Object.keys(newErrors).length > 0) {
            setMobileSection('form');
        }
        return Object.keys(newErrors).length === 0;
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (validate()) {
            const isNumberNewOrChanged = !user || user.Number !== formState.Number;
            const finalCrmPerson = selectedCrmPerson === 'CUSTOM' ? customCrmPerson.trim() : selectedCrmPerson;

            const updatedUserData: Omit<User, 'id'> = {
                ...formState,
                Number: (formState.Number || '').trim(),
                FullName: (formState.FullName || '').trim(),
                crmPerson: finalCrmPerson || null,
                lastEditedBy: currentUserName,
                registeredBy: user?.registeredBy || currentUserName,
                phoneRegisteredBy: isNumberNewOrChanged
                    ? currentUserName
                    : user?.phoneRegisteredBy || currentUserName,
                successful_calls: user?.successful_calls ?? formState.successful_calls ?? 0,
                total_calls: user?.total_calls ?? formState.total_calls ?? 0,
                last_successful_call: user?.last_successful_call ?? formState.last_successful_call ?? null,
            };
            onSave(updatedUserData);
        }
    };

    if (!isOpen) return null;

    const cleanPhone = (formState.Number || '').replace(/[^\d+]/g, '');
    const answeredCount = telephonyLogs.filter(c => (Number(c.callDuration) || 0) > 5).length;
    const missedCount = telephonyLogs.length - answeredCount;
    const filteredLogs = telephonyLogs.filter(c => {
        const isAnswered = (Number(c.callDuration) || 0) > 5;
        if (callFilterTab === 'new') return !isAnswered;
        if (callFilterTab === 'answered') return isAnswered;
        return true;
    });

    const successfulStat =
        formState.successful_calls !== null && formState.successful_calls !== undefined
            ? formState.successful_calls
            : user?.successful_calls ?? 0;
    const totalStat =
        formState.total_calls !== null && formState.total_calls !== undefined
            ? formState.total_calls
            : user?.total_calls ?? 0;
    const lastSuccessStat = formState.last_successful_call || user?.last_successful_call || null;

    return (
        <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px] flex justify-center items-center z-50 p-2 sm:p-4"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden"
                onClick={e => e.stopPropagation()}
            >
                {/* Sticky Header with Quick Phone Actions */}
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-white dark:bg-slate-900 shrink-0">
                    <div className="min-w-0">
                        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                            {user ? `ویرایش پرونده: ${user.FullName || 'بدون نام'}` : 'ثبت مشتری جدید'}
                        </h2>
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex-wrap">
                            <span>ثبت‌کننده: {currentUserName}</span>
                            {user?.CarModel && (
                                <>
                                    <span aria-hidden="true">·</span>
                                    <span>{user.CarModel}</span>
                                </>
                            )}
                            {cleanPhone && (
                                <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums" dir="ltr">{cleanPhone}</span>
                                </>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {cleanPhone && (
                            <>
                                <a
                                    href={`tel:${cleanPhone}`}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                                    title="تماس مستقیم با مشتری"
                                >
                                    <Phone className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">تماس</span>
                                </a>
                                <button
                                    type="button"
                                    onClick={handleCopyPhone}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap"
                                    title="کپی شماره تماس"
                                >
                                    {copiedPhone ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                    )}
                                    <span className="hidden sm:inline">{copiedPhone ? 'کپی شد' : 'کپی شماره'}</span>
                                </button>
                            </>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="بستن"
                            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                            <CloseIcon />
                        </button>
                    </div>
                </div>

                {/* Mobile Tab Switcher (keeps form above the fold on mobile) */}
                <div className="lg:hidden px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 shrink-0">
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                        <button
                            type="button"
                            onClick={() => setMobileSection('form')}
                            className={`py-2 px-3 rounded-md text-xs font-bold transition-colors whitespace-nowrap ${
                                mobileSection === 'form'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400'
                            }`}
                        >
                            اطلاعات و یادداشت مشتری
                        </button>
                        <button
                            type="button"
                            onClick={() => setMobileSection('calls')}
                            className={`py-2 px-3 rounded-md text-xs font-bold transition-colors whitespace-nowrap tabular-nums ${
                                mobileSection === 'calls'
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400'
                            }`}
                        >
                            سوابق تماس ({telephonyLogs.length.toLocaleString('fa-IR')})
                        </button>
                    </div>
                </div>

                {/* Two-Column Body */}
                <form onSubmit={handleSubmit} className="flex-1 flex flex-col overflow-hidden">
                    <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
                        {/* Primary Column (Right in RTL): Core Customer Fields + Status + Follow-up Note */}
                        <div
                            className={`lg:col-span-7 p-5 sm:p-6 space-y-5 lg:border-l border-slate-200 dark:border-slate-800 ${
                                mobileSection === 'calls' ? 'hidden lg:block' : 'block'
                            }`}
                        >
                            {/* 1. One-Tap Lead Status Selector */}
                            <div className="space-y-2">
                                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                                    وضعیت فعلی سرنخ (تغییر با یک کلیک)
                                </label>
                                <div className="flex flex-wrap gap-1.5">
                                    {LEAD_STATUS_OPTIONS.map(opt => {
                                        const isActive = (formState.leadStatus || LeadStatus.NEW) === opt.value;
                                        return (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                onClick={() => handleChange('leadStatus', opt.value)}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                                                    isActive
                                                        ? opt.activeClass
                                                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/70'
                                                }`}
                                            >
                                                {opt.shortLabel}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Conditional Fail Reason when status is LOST */}
                            {formState.leadStatus === LeadStatus.LOST && (
                                <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 space-y-2.5">
                                    <label className="block text-xs font-bold text-rose-800 dark:text-rose-300">
                                        علت شکست معامله (الزامی برای وضعیت ناموفق)
                                    </label>
                                    <select
                                        value={formState.failReason || ''}
                                        onChange={e => handleChange('failReason', e.target.value)}
                                        className="w-full px-3 py-2 text-xs rounded-lg border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
                                    >
                                        <option value="">-- انتخاب علت شکست معامله --</option>
                                        <option value="قیمت بالا / عدم توافق مالی روی جزئیات معامله">قیمت بالا / عدم توافق مالی روی جزئیات معامله</option>
                                        <option value="انصراف مشتری از خرید خودرو / تغییر تصمیم">انصراف مشتری از خرید خودرو / تغییر تصمیم</option>
                                        <option value="خرید از رقیب یا همکار دیگر">خرید از رقیب یا همکار دیگر</option>
                                        <option value="عدم تایید خودرو در کارشناسی فنی و بدنه">عدم تایید خودرو در کارشناسی فنی و بدنه</option>
                                        <option value="عدم تامین نقدینگی / عدم موافقت با شرایط پرداخت">عدم تامین نقدینگی / عدم موافقت با شرایط پرداخت</option>
                                        <option value="عدم پاسخگویی مشتری به تماس‌ها و پیگیری‌های مکرر">عدم پاسخگویی مشتری به تماس‌ها و پیگیری‌های مکرر</option>
                                        <option value="یافتن مورد مناسب‌تر در بازار آزاد">یافتن مورد مناسب‌تر در بازار آزاد</option>
                                        <option value="سایر دلایل">سایر دلایل</option>
                                    </select>
                                    {errors.failReason && (
                                        <p className="text-rose-600 dark:text-rose-400 text-xs font-semibold">{errors.failReason}</p>
                                    )}
                                    <textarea
                                        value={formState.failExplanation || ''}
                                        onChange={e => handleChange('failExplanation', e.target.value)}
                                        placeholder="توضیحات تکمیلی علت عدم خرید..."
                                        rows={2}
                                        className="w-full px-3 py-2 text-xs rounded-lg border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
                                    />
                                </div>
                            )}

                            {/* 2. Core Identity Fields */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 border-t border-slate-100 dark:border-slate-800">
                                <div>
                                    <label
                                        htmlFor="FullName"
                                        className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                                    >
                                        نام کامل مشتری <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                        type="text"
                                        id="FullName"
                                        value={formState.FullName}
                                        onChange={e => handleChange('FullName', e.target.value)}
                                        placeholder="نام و نام خانوادگی مشتری"
                                        className={`w-full px-3.5 py-2.5 text-sm rounded-lg border bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                                            errors.FullName
                                                ? 'border-rose-500'
                                                : 'border-slate-300 dark:border-slate-700'
                                        }`}
                                    />
                                    {errors.FullName && (
                                        <p className="text-rose-600 dark:text-rose-400 text-xs mt-1">{errors.FullName}</p>
                                    )}
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label
                                            htmlFor="Number"
                                            className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                                        >
                                            شماره تماس <span className="text-rose-500">*</span>
                                        </label>
                                        {formState.Number && (
                                            <button
                                                type="button"
                                                onClick={() => loadTelephonyLogs(formState.Number)}
                                                disabled={isLoadingTelephonyLogs}
                                                className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 disabled:opacity-60"
                                            >
                                                <RefreshCw className={`w-3 h-3 ${isLoadingTelephonyLogs ? 'animate-spin' : ''}`} />
                                                <span>استعلام VoIP</span>
                                            </button>
                                        )}
                                    </div>
                                    <input
                                        type="tel"
                                        id="Number"
                                        value={formState.Number}
                                        onChange={e => handleChange('Number', e.target.value)}
                                        onBlur={() => {
                                            if (formState.Number && formState.Number.trim().length >= 10) {
                                                loadTelephonyLogs(formState.Number);
                                            }
                                        }}
                                        placeholder="09123456789"
                                        dir="ltr"
                                        className={`w-full px-3.5 py-2.5 text-sm rounded-lg border bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                                            errors.Number
                                                ? 'border-rose-500'
                                                : 'border-slate-300 dark:border-slate-700'
                                        }`}
                                    />
                                    {errors.Number && (
                                        <p className="text-rose-600 dark:text-rose-400 text-xs mt-1">{errors.Number}</p>
                                    )}
                                </div>

                                <div>
                                    <label
                                        htmlFor="CarModel"
                                        className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                                    >
                                        <Car className="w-3.5 h-3.5 text-slate-400" />
                                        <span>خودروی درخواستی</span>
                                    </label>
                                    <select
                                        id="CarModel"
                                        value={formState.CarModel}
                                        onChange={e => handleChange('CarModel', e.target.value)}
                                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                    >
                                        {CAR_MODELS.map(model => (
                                            <option key={model} value={model}>{model}</option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label
                                        htmlFor="crmPerson"
                                        className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                                    >
                                        <Headphones className="w-3.5 h-3.5 text-slate-400" />
                                        <span>کارشناس پاسخگو</span>
                                    </label>
                                    <select
                                        id="crmPerson"
                                        value={selectedCrmPerson}
                                        onChange={e => {
                                            const val = e.target.value;
                                            setSelectedCrmPerson(val);
                                            if (val !== 'CUSTOM') setCustomCrmPerson('');
                                        }}
                                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                    >
                                        <option value="">-- بدون پاسخگو / نامشخص --</option>
                                        {availableCrmPersons.map(p => (
                                            <option key={p} value={p}>
                                                {p} {p === currentUserName ? '(شما)' : ''}
                                            </option>
                                        ))}
                                        <option value="CUSTOM">سایر (وارد کردن نام دستی)...</option>
                                    </select>
                                    {selectedCrmPerson === 'CUSTOM' && (
                                        <input
                                            type="text"
                                            value={customCrmPerson}
                                            onChange={e => setCustomCrmPerson(e.target.value)}
                                            placeholder="نام و نام خانوادگی کارشناس پاسخگو..."
                                            className="w-full px-3.5 py-2 mt-2 text-sm rounded-lg border border-sky-300 dark:border-sky-700 bg-sky-50/40 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                        />
                                    )}
                                </div>
                            </div>

                            {/* 3. Elevated Notes / Follow-Up Description with Quick Templates */}
                            <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <label
                                        htmlFor="Decription"
                                        className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300"
                                    >
                                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                                        <span>گزارش تماس و یادداشت پیگیری</span>
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => handleAppendMySignature()}
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                                    >
                                        <PlusCircle className="w-3.5 h-3.5" />
                                        <span>درج نام و تاریخ من</span>
                                    </button>
                                </div>

                                <textarea
                                    id="Decription"
                                    rows={4}
                                    value={formState.Decription}
                                    onChange={e => handleChange('Decription', e.target.value)}
                                    placeholder="خلاصه صحبت، نیاز مشتری، زمان تماس بعدی یا نتیجه پیگیری را ثبت کنید..."
                                    className="w-full px-3.5 py-2.5 text-sm leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                />

                                <div className="flex flex-wrap gap-1.5">
                                    {QUICK_NOTE_TEMPLATES.map(tpl => (
                                        <button
                                            key={tpl}
                                            type="button"
                                            onClick={() => handleAppendMySignature(tpl)}
                                            className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 transition-colors"
                                        >
                                            + {tpl}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* 4. Collapsible Secondary Details (Channel, Province, City) */}
                            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                                <button
                                    type="button"
                                    onClick={() => setIsExtraOpen(v => !v)}
                                    className="w-full flex items-center justify-between py-1 text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                                >
                                    <span className="inline-flex items-center gap-1.5">
                                        <MapPin className="w-3.5 h-3.5" />
                                        <span>اطلاعات تکمیلی (کانال تبلیغاتی، استان و شهر)</span>
                                        {(formState.reference || formState.Province || formState.City) && (
                                            <span className="font-normal text-slate-400">
                                                · {[formState.reference, formState.Province, formState.City].filter(Boolean).join(' / ')}
                                            </span>
                                        )}
                                    </span>
                                    {isExtraOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                </button>

                                {isExtraOpen && (
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
                                        <div>
                                            <label
                                                htmlFor="reference"
                                                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                                            >
                                                مرجع / کانال
                                            </label>
                                            <input
                                                type="text"
                                                id="reference"
                                                list="usermodal-ad-channels"
                                                value={formState.reference}
                                                onChange={e => handleChange('reference', e.target.value)}
                                                placeholder="اینستاگرام، دیوار، وب‌سایت..."
                                                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                            />
                                            <datalist id="usermodal-ad-channels">
                                                <option value="اینستاگرام" />
                                                <option value="دیوار" />
                                                <option value="وب‌سایت نمایندگی" />
                                                <option value="تلگرام" />
                                                <option value="بله و واتساپ" />
                                                <option value="پیامک انبوه" />
                                                <option value="مراجعه حضوری و معرفی مشتریان" />
                                            </datalist>
                                        </div>
                                        <div>
                                            <label
                                                htmlFor="Province"
                                                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                                            >
                                                استان
                                            </label>
                                            <input
                                                type="text"
                                                id="Province"
                                                value={formState.Province || ''}
                                                onChange={e => handleChange('Province', e.target.value)}
                                                placeholder="نام استان"
                                                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                            />
                                        </div>
                                        <div>
                                            <label
                                                htmlFor="City"
                                                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
                                            >
                                                شهر
                                            </label>
                                            <input
                                                type="text"
                                                id="City"
                                                value={formState.City}
                                                onChange={e => handleChange('City', e.target.value)}
                                                placeholder="نام شهر"
                                                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Secondary Column (Left in RTL): VoIP Summary & Call History */}
                        <div
                            className={`lg:col-span-5 bg-slate-50/70 dark:bg-slate-950/40 p-5 sm:p-6 flex flex-col gap-4 ${
                                mobileSection === 'form' ? 'hidden lg:flex' : 'flex'
                            }`}
                        >
                            {/* Header */}
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <PhoneCall className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                                        سوابق تماس سانترال
                                    </h3>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => loadTelephonyLogs(formState.Number || user?.Number)}
                                    disabled={isLoadingTelephonyLogs}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
                                >
                                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingTelephonyLogs ? 'animate-spin' : ''}`} />
                                    <span>بروزرسانی</span>
                                </button>
                            </div>

                            {/* Compact Hairline Stats Row */}
                            <div className="grid grid-cols-3 divide-x divide-x-reverse divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800 py-3">
                                <div className="px-2 text-center">
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">تماس موفق</div>
                                    <div className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                                        {successfulStat.toLocaleString('fa-IR')}
                                    </div>
                                </div>
                                <div className="px-2 text-center">
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">کل تماس‌ها</div>
                                    <div className="text-base font-bold font-mono tabular-nums text-slate-800 dark:text-slate-200 mt-0.5">
                                        {totalStat.toLocaleString('fa-IR')}
                                    </div>
                                </div>
                                <div className="px-2 text-center">
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">آخرین موفق</div>
                                    <div
                                        className="text-xs font-semibold text-slate-700 dark:text-slate-300 mt-1 truncate"
                                        title={lastSuccessStat || ''}
                                    >
                                        {lastSuccessStat ? formatCallDate(lastSuccessStat) : '—'}
                                    </div>
                                </div>
                            </div>

                            {/* Filter Tabs */}
                            {telephonyLogs.length > 0 && (
                                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
                                    <button
                                        type="button"
                                        onClick={() => setCallFilterTab('all')}
                                        className={`flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap tabular-nums ${
                                            callFilterTab === 'all'
                                                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                                        }`}
                                    >
                                        همه ({telephonyLogs.length.toLocaleString('fa-IR')})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setCallFilterTab('answered')}
                                        className={`flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap tabular-nums ${
                                            callFilterTab === 'answered'
                                                ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-emerald-700'
                                        }`}
                                    >
                                        پاسخ‌داده‌شده ({answeredCount.toLocaleString('fa-IR')})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setCallFilterTab('new')}
                                        className={`flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap tabular-nums ${
                                            callFilterTab === 'new'
                                                ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-xs'
                                                : 'text-slate-600 dark:text-slate-400 hover:text-amber-700'
                                        }`}
                                    >
                                        بی‌پاسخ ({missedCount.toLocaleString('fa-IR')})
                                    </button>
                                </div>
                            )}

                            {/* Call List */}
                            {isLoadingTelephonyLogs ? (
                                <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                    <RefreshCw className="w-5 h-5 text-sky-600 animate-spin" />
                                    <span>در حال دریافت سوابق تماس از سانترال...</span>
                                </div>
                            ) : telephonyError ? (
                                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <AlertCircle className="w-4 h-4 shrink-0" />
                                        <span>{telephonyError}</span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => loadTelephonyLogs(formState.Number || user?.Number)}
                                        className="font-semibold underline shrink-0"
                                    >
                                        تلاش مجدد
                                    </button>
                                </div>
                            ) : telephonyLogs.length === 0 ? (
                                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 px-3">
                                    {formState.Number ? (
                                        <span>
                                            سابقه تماسی برای شماره{' '}
                                            <strong className="font-mono text-slate-700 dark:text-slate-200" dir="ltr">
                                                {normalizeToTelephonyNumber(formState.Number)}
                                            </strong>{' '}
                                            ثبت نشده است.
                                        </span>
                                    ) : (
                                        <span>با وارد کردن شماره تماس، تاریخچه مکالمات سانترال اینجا نمایش داده می‌شود.</span>
                                    )}
                                </div>
                            ) : (
                                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[380px] overflow-y-auto -mx-2 px-2">
                                    {filteredLogs.map((call, idx) => {
                                        const isInbound =
                                            call.direction === 'enterprise_did' ||
                                            call.direction?.toLowerCase().includes('in');
                                        const dur = Number(call.callDuration) || 0;
                                        const isAnswered = dur > 5;
                                        const formattedDuration =
                                            dur > 0
                                                ? dur >= 60
                                                    ? `${Math.floor(dur / 60)} دقیقه و ${dur % 60} ثانیه`
                                                    : `${dur} ثانیه`
                                                : '۰ ثانیه';
                                        const rawId = extractResponderIdentifier(call, formState.Number || user?.Number);
                                        const resolved = resolveTelephonyResponderName(
                                            rawId,
                                            staffUsers,
                                            getResponderAliases()
                                        );

                                        return (
                                            <div key={call.id || idx} className="py-3 space-y-1.5 text-xs">
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        {isInbound ? (
                                                            <PhoneIncoming className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                                        ) : (
                                                            <PhoneOutgoing className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                                                        )}
                                                        <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                                            {isInbound ? 'ورودی' : 'خروجی'}
                                                        </span>
                                                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                                                        <span
                                                            className={
                                                                isAnswered
                                                                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                                                    : 'font-semibold text-amber-700 dark:text-amber-400'
                                                            }
                                                        >
                                                            {isAnswered ? 'پاسخ‌داده‌شده' : 'بی‌پاسخ'}
                                                        </span>
                                                    </div>
                                                    <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                                                        {call.callTime ? formatCallDate(call.callTime) : '-'}
                                                    </span>
                                                </div>

                                                <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-600 dark:text-slate-400 pr-5">
                                                    <span>پاسخگو: {resolved.name}</span>
                                                    <span aria-hidden="true">·</span>
                                                    <span className="inline-flex items-center gap-1 tabular-nums">
                                                        <Clock className="w-3 h-3" />
                                                        {formattedDuration}
                                                    </span>
                                                    {call.queueName && (
                                                        <>
                                                            <span aria-hidden="true">·</span>
                                                            <span>صف {call.queueName}</span>
                                                        </>
                                                    )}
                                                    <span aria-hidden="true">·</span>
                                                    <span>{formatDisconnectionCause(call.disconnectionCause)}</span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Sticky Footer */}
                    <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
                        <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                            <span>تغییرات با نام {currentUserName} ثبت می‌شوند</span>
                        </div>
                        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                            <button
                                type="button"
                                onClick={onClose}
                                className="px-5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold transition-colors"
                            >
                                انصراف
                            </button>
                            <button
                                type="submit"
                                className="px-6 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs transition-colors"
                            >
                                {user ? 'ذخیره تغییرات' : 'ثبت مشتری جدید'}
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default UserModal;

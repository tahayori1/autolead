import React, { useEffect, useMemo, useState } from 'react';
import {
    X,
    Send,
    Share2,
    Copy,
    Check,
    Users,
    Smartphone,
    MessageSquare,
    Search,
    Loader2,
    FileText,
    Rotate3d,
    BookOpen,
    AlertCircle,
} from 'lucide-react';
import type { Car, User } from '../types';
import { getUsers, sendSMS } from '../services/api';
import { findKermanMotorProduct } from '../utils/kermanMotorResources';
import {
    buildCatalogShareUrl,
    copyPlainText,
    isValidIranMobile,
    normalizeIranMobile,
    shareOrCopyText,
} from '../utils/surveyLinks';

interface SendCatalogModalProps {
    isOpen: boolean;
    car: Car | null;
    isAuthenticated?: boolean;
    dealershipName?: string;
    onClose: () => void;
}

const formatWhatsAppPhone = (phone: string): string => {
    const clean = normalizeIranMobile(phone);
    if (clean.startsWith('09') && clean.length === 11) {
        return `98${clean.slice(1)}`;
    }
    return '';
};

const SendCatalogModal: React.FC<SendCatalogModalProps> = ({
    isOpen,
    car,
    isAuthenticated = false,
    dealershipName,
    onClose,
}) => {
    const [mode, setMode] = useState<'manual' | 'crm'>('manual');
    const [manualPhone, setManualPhone] = useState('');
    const [manualName, setManualName] = useState('');

    const [crmUsers, setCrmUsers] = useState<User[]>([]);
    const [crmLoading, setCrmLoading] = useState(false);
    const [crmError, setCrmError] = useState<string | null>(null);
    const [crmSearch, setCrmSearch] = useState('');
    const [selectedCrmUser, setSelectedCrmUser] = useState<User | null>(null);

    const [includePdf, setIncludePdf] = useState(true);
    const [include360, setInclude360] = useState(true);
    const [includeManual, setIncludeManual] = useState(false);

    const [customMessage, setCustomMessage] = useState('');
    const [isMessageEdited, setIsMessageEdited] = useState(false);

    const [sendingSms, setSendingSms] = useState(false);
    const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [copiedLink, setCopiedLink] = useState(false);

    const kmProduct = useMemo(() => (car ? findKermanMotorProduct(car) : null), [car]);
    const catalogUrl = useMemo(() => (car ? buildCatalogShareUrl(car) : ''), [car]);

    const recipientName = mode === 'crm' ? selectedCrmUser?.FullName || '' : manualName.trim();
    const recipientPhone = normalizeIranMobile(
        mode === 'crm' ? selectedCrmUser?.Number || '' : manualPhone
    );

    const primaryCatalogUrl = kmProduct?.catalogLinks?.[0]?.url || '';
    const primaryManualUrl = kmProduct?.manualLinks?.[0]?.url || '';

    const buildDefaultMessage = useMemo(() => {
        if (!car) return '';
        const greeting = recipientName ? `${recipientName} گرامی، سلام` : 'سلام و احترام';
        const dealerLine = dealershipName?.trim() ? `نمایندگی ${dealershipName.trim()}` : 'نمایندگی';
        const lines: string[] = [
            greeting,
            `کاتالوگ، مشخصات فنی و امکانات «${car.name}» از ${dealerLine}:`,
            catalogUrl,
        ];
        if (includePdf && primaryCatalogUrl) {
            lines.push(`فایل PDF کاتالوگ: ${primaryCatalogUrl}`);
        }
        if (include360 && kmProduct?.view360Url) {
            lines.push(`نمای ۳۶۰ درجه: ${kmProduct.view360Url}`);
        }
        if (includeManual && primaryManualUrl) {
            lines.push(`دفترچه راهنما و گارانتی: ${primaryManualUrl}`);
        }
        return lines.join('\n');
    }, [car, recipientName, dealershipName, catalogUrl, includePdf, include360, includeManual, primaryCatalogUrl, primaryManualUrl, kmProduct?.view360Url]);

    useEffect(() => {
        if (!isOpen) return;
        setFeedback(null);
        setCopiedLink(false);
        setIsMessageEdited(false);
        setManualPhone('');
        setManualName('');
        setSelectedCrmUser(null);
        setCrmSearch('');
        setMode('manual');
        setIncludePdf(true);
        setInclude360(true);
        setIncludeManual(false);
    }, [isOpen, car?.id]);

    useEffect(() => {
        if (!isMessageEdited) {
            setCustomMessage(buildDefaultMessage);
        }
    }, [buildDefaultMessage, isMessageEdited]);

    useEffect(() => {
        if (!isOpen || !isAuthenticated || mode !== 'crm' || crmUsers.length > 0 || crmLoading) return;
        let cancelled = false;
        setCrmLoading(true);
        setCrmError(null);
        getUsers({ items: 300 })
            .then((list) => {
                if (!cancelled) {
                    setCrmUsers(Array.isArray(list) ? list : []);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setCrmError('دریافت لیست مشتریان CRM ممکن نشد.');
                }
            })
            .finally(() => {
                if (!cancelled) setCrmLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [isOpen, isAuthenticated, mode, crmUsers.length, crmLoading]);

    const filteredCrmUsers = useMemo(() => {
        const q = crmSearch.trim().toLowerCase();
        if (!q) return crmUsers.slice(0, 40);
        return crmUsers
            .filter((u) => {
                const name = (u.FullName || '').toLowerCase();
                const phone = (u.Number || '').toLowerCase();
                const model = (u.CarModel || '').toLowerCase();
                return name.includes(q) || phone.includes(q) || model.includes(q);
            })
            .slice(0, 40);
    }, [crmUsers, crmSearch]);

    if (!isOpen || !car) return null;

    const handleCopyLink = async () => {
        const ok = await copyPlainText(catalogUrl);
        if (ok) {
            setCopiedLink(true);
            setFeedback({ type: 'success', text: 'لینک مستقیم کاتالوگ کپی شد.' });
            setTimeout(() => setCopiedLink(false), 2000);
        } else {
            setFeedback({ type: 'error', text: 'کپی لینک انجام نشد.' });
        }
    };

    const handleShare = async () => {
        const res = await shareOrCopyText({
            title: `کاتالوگ ${car.name}`,
            text: customMessage || buildDefaultMessage,
            url: catalogUrl,
        });
        if (res === 'shared') {
            setFeedback({ type: 'success', text: 'پنجره اشتراک‌گذاری باز شد.' });
        } else if (res === 'copied') {
            setFeedback({ type: 'success', text: 'متن و لینک کاتالوگ در حافظه کپی شد.' });
        } else if (res === 'failed') {
            setFeedback({ type: 'error', text: 'اشتراک‌گذاری در این مرورگر در دسترس نیست.' });
        }
    };

    const handleWhatsApp = () => {
        const text = encodeURIComponent(customMessage || buildDefaultMessage);
        const waPhone = formatWhatsAppPhone(recipientPhone);
        const url = waPhone
            ? `https://wa.me/${waPhone}?text=${text}`
            : `https://wa.me/?text=${text}`;
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleTelegram = () => {
        const url = `https://t.me/share/url?url=${encodeURIComponent(catalogUrl)}&text=${encodeURIComponent(
            customMessage || buildDefaultMessage
        )}`;
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleSendSms = async () => {
        if (!isAuthenticated) {
            setFeedback({
                type: 'error',
                text: 'برای ارسال مستقیم پیامک، ابتدا وارد حساب کاربری نمایندگی شوید.',
            });
            return;
        }
        if (!isValidIranMobile(recipientPhone)) {
            setFeedback({
                type: 'error',
                text: 'لطفاً یک شماره موبایل معتبر با فرمت 09xxxxxxxxx انتخاب یا وارد کنید.',
            });
            return;
        }
        const messageText = (customMessage || buildDefaultMessage).trim();
        if (!messageText) {
            setFeedback({ type: 'error', text: 'متن پیامک نمی‌تواند خالی باشد.' });
            return;
        }

        setSendingSms(true);
        setFeedback(null);
        try {
            await sendSMS(recipientPhone, messageText);
            setFeedback({
                type: 'success',
                text: `پیامک کاتالوگ ${car.name} با موفقیت به شماره ${recipientPhone} ارسال شد.`,
            });
        } catch (err: any) {
            setFeedback({
                type: 'error',
                text: err?.message || 'ارسال پیامک با خطا مواجه شد. اتصال اینترنت یا تنظیمات پیامک را بررسی کنید.',
            });
        } finally {
            setSendingSms(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-slate-950/70 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label={`ارسال کاتالوگ ${car.name}`}
            onClick={onClose}
        >
            <div
                className="relative w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
                    <div className="min-w-0">
                        <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                            <Share2 className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
                            <span>ارسال کاتالوگ برای مشتری</span>
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {car.brand ? `${car.brand} • ` : ''}
                            {car.name}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition shrink-0"
                        aria-label="بستن پنجره ارسال کاتالوگ"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <div className="p-5 space-y-4">
                    {/* Direct Catalog Link Preview */}
                    <div className="rounded-2xl bg-sky-50/80 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 p-3.5">
                        <div className="text-[11px] font-bold text-sky-700 dark:text-sky-300 mb-1.5">
                            لینک مستقیم کاتالوگ (قابل مشاهده بدون نیاز به ورود)
                        </div>
                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                readOnly
                                dir="ltr"
                                value={catalogUrl}
                                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono rounded-xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 outline-none"
                            />
                            <button
                                type="button"
                                onClick={handleCopyLink}
                                className="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition"
                            >
                                {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                {copiedLink ? 'کپی شد' : 'کپی'}
                            </button>
                        </div>
                    </div>

                    {/* Optional Official Kerman Motor Attachments */}
                    {kmProduct && (primaryCatalogUrl || kmProduct.view360Url || primaryManualUrl) && (
                        <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2">
                            <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                پیوست لینک‌های رسمی کرمان موتور در متن پیام:
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {primaryCatalogUrl && (
                                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={includePdf}
                                            onChange={(e) => {
                                                setIncludePdf(e.target.checked);
                                                setIsMessageEdited(false);
                                            }}
                                            className="rounded text-sky-600"
                                        />
                                        <FileText className="w-3.5 h-3.5 text-rose-500" />
                                        PDF کاتالوگ
                                    </label>
                                )}
                                {kmProduct.view360Url && (
                                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={include360}
                                            onChange={(e) => {
                                                setInclude360(e.target.checked);
                                                setIsMessageEdited(false);
                                            }}
                                            className="rounded text-sky-600"
                                        />
                                        <Rotate3d className="w-3.5 h-3.5 text-sky-500" />
                                        نمای ۳۶۰°
                                    </label>
                                )}
                                {primaryManualUrl && (
                                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={includeManual}
                                            onChange={(e) => {
                                                setIncludeManual(e.target.checked);
                                                setIsMessageEdited(false);
                                            }}
                                            className="rounded text-sky-600"
                                        />
                                        <BookOpen className="w-3.5 h-3.5 text-emerald-500" />
                                        دفترچه راهنما
                                    </label>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Recipient Mode Tabs */}
                    <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl">
                            <button
                                type="button"
                                onClick={() => setMode('manual')}
                                className={`py-2 px-3 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 transition ${
                                    mode === 'manual'
                                        ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 shadow-sm'
                                        : 'text-slate-600 dark:text-slate-400'
                                }`}
                            >
                                <Smartphone className="w-4 h-4" />
                                شماره دلخواه
                            </button>
                            <button
                                type="button"
                                disabled={!isAuthenticated}
                                onClick={() => setMode('crm')}
                                className={`py-2 px-3 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50 disabled:cursor-not-allowed ${
                                    mode === 'crm'
                                        ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 shadow-sm'
                                        : 'text-slate-600 dark:text-slate-400'
                                }`}
                                title={isAuthenticated ? 'انتخاب از مشتریان ثبت‌شده در CRM' : 'نیاز به ورود به پنل'}
                            >
                                <Users className="w-4 h-4" />
                                مشتریان CRM
                            </button>
                        </div>

                        {mode === 'manual' ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                                        شماره موبایل مشتری
                                    </label>
                                    <input
                                        type="tel"
                                        dir="ltr"
                                        placeholder="09123456789"
                                        value={manualPhone}
                                        onChange={(e) => setManualPhone(e.target.value)}
                                        className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                                        نام مشتری (اختیاری)
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="مثلاً: آقای رضایی"
                                        value={manualName}
                                        onChange={(e) => {
                                            setManualName(e.target.value);
                                            setIsMessageEdited(false);
                                        }}
                                        className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500"
                                    />
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                <div className="relative">
                                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="text"
                                        placeholder="جستجو بر اساس نام، شماره یا خودروی مشتری CRM..."
                                        value={crmSearch}
                                        onChange={(e) => setCrmSearch(e.target.value)}
                                        className="w-full pr-9 pl-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500"
                                    />
                                </div>

                                {crmLoading ? (
                                    <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        در حال دریافت لیست مشتریان CRM...
                                    </div>
                                ) : crmError ? (
                                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                                        <AlertCircle className="w-4 h-4 shrink-0" />
                                        {crmError}
                                    </div>
                                ) : (
                                    <div className="max-h-44 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                                        {filteredCrmUsers.length === 0 ? (
                                            <div className="py-5 text-center text-xs text-slate-400">
                                                مشتری با این مشخصات یافت نشد.
                                            </div>
                                        ) : (
                                            filteredCrmUsers.map((u) => {
                                                const active = selectedCrmUser?.id === u.id;
                                                return (
                                                    <button
                                                        key={u.id}
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedCrmUser(u);
                                                            setIsMessageEdited(false);
                                                        }}
                                                        className={`w-full px-3.5 py-2.5 text-right flex items-center justify-between gap-2 transition ${
                                                            active
                                                                ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-900 dark:text-sky-200'
                                                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-200'
                                                        }`}
                                                    >
                                                        <div className="min-w-0">
                                                            <div className="text-xs font-bold truncate">
                                                                {u.FullName || 'بدون نام'}
                                                            </div>
                                                            {u.CarModel && (
                                                                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                                                    علاقه‌مند به: {u.CarModel}
                                                                </div>
                                                            )}
                                                        </div>
                                                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0" dir="ltr">
                                                            {u.Number || '—'}
                                                        </span>
                                                    </button>
                                                );
                                            })
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Message Body */}
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                                متن پیام ارسالی
                            </label>
                            {isMessageEdited && (
                                <button
                                    type="button"
                                    onClick={() => setIsMessageEdited(false)}
                                    className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                                >
                                    بازنشانی متن پیش‌فرض
                                </button>
                            )}
                        </div>
                        <textarea
                            rows={5}
                            value={customMessage}
                            onChange={(e) => {
                                setCustomMessage(e.target.value);
                                setIsMessageEdited(true);
                            }}
                            className="w-full p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm leading-relaxed text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500"
                        />
                    </div>

                    {/* Feedback Banner */}
                    {feedback && (
                        <div
                            className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 ${
                                feedback.type === 'success'
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                    : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                            }`}
                        >
                            {feedback.type === 'success' ? (
                                <Check className="w-4 h-4 shrink-0" />
                            ) : (
                                <AlertCircle className="w-4 h-4 shrink-0" />
                            )}
                            <span>{feedback.text}</span>
                        </div>
                    )}

                    {/* Action Buttons */}
                    <div className="space-y-2.5 pt-1">
                        {isAuthenticated && (
                            <button
                                type="button"
                                onClick={handleSendSms}
                                disabled={sendingSms}
                                className="w-full py-3 px-4 rounded-2xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-sm transition"
                            >
                                {sendingSms ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                    <MessageSquare className="w-4 h-4" />
                                )}
                                {sendingSms ? 'در حال ارسال پیامک...' : 'ارسال با پیامک (SMS)'}
                            </button>
                        )}

                        <div className="grid grid-cols-3 gap-2">
                            <button
                                type="button"
                                onClick={handleShare}
                                className="py-2.5 px-3 rounded-2xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                            >
                                <Share2 className="w-4 h-4" />
                                اشتراک‌گذاری
                            </button>
                            <button
                                type="button"
                                onClick={handleWhatsApp}
                                className="py-2.5 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                            >
                                <Send className="w-4 h-4" />
                                واتساپ
                            </button>
                            <button
                                type="button"
                                onClick={handleTelegram}
                                className="py-2.5 px-3 rounded-2xl bg-blue-500 hover:bg-blue-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                            >
                                <Send className="w-4 h-4" />
                                تلگرام
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default SendCatalogModal;

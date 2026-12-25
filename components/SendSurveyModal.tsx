import React, { useEffect, useMemo, useState } from 'react';
import {
    X,
    Share2,
    Copy,
    Check,
    Send,
    MessageSquare,
    Users,
    Search,
    Loader2,
    RefreshCw,
    ClipboardCheck,
    AlertCircle,
} from 'lucide-react';
import type { User } from '../types';
import { createCustomerJournal, getUsers, sendSMS } from '../services/api';
import {
    buildSurveyUrlForCustomer,
    copyPlainText,
    generateSurveyTokenId,
    isValidIranMobile,
    normalizeIranMobile,
    shareOrCopyText,
} from '../utils/surveyLinks';

interface SendSurveyModalProps {
    isOpen: boolean;
    initialCustomer?: User | null;
    dealershipName?: string;
    onClose: () => void;
    onSent?: (message: string) => void;
}

const formatWhatsAppPhone = (phone: string): string => {
    const clean = normalizeIranMobile(phone);
    if (clean.startsWith('09') && clean.length === 11) {
        return `98${clean.slice(1)}`;
    }
    return '';
};

const SendSurveyModal: React.FC<SendSurveyModalProps> = ({
    isOpen,
    initialCustomer = null,
    dealershipName,
    onClose,
    onSent,
}) => {
    const [selectedCustomer, setSelectedCustomer] = useState<User | null>(initialCustomer);
    const [carModel, setCarModel] = useState('');
    const [tokenId, setTokenId] = useState('');

    const [crmUsers, setCrmUsers] = useState<User[]>([]);
    const [crmLoading, setCrmLoading] = useState(false);
    const [crmError, setCrmError] = useState<string | null>(null);
    const [crmSearch, setCrmSearch] = useState('');
    const [showPicker, setShowPicker] = useState(false);

    const [customMessage, setCustomMessage] = useState('');
    const [isMessageEdited, setIsMessageEdited] = useState(false);
    const [sendingSms, setSendingSms] = useState(false);
    const [copiedLink, setCopiedLink] = useState(false);
    const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    useEffect(() => {
        if (!isOpen) return;
        setSelectedCustomer(initialCustomer || null);
        setCarModel(initialCustomer?.CarModel || '');
        setTokenId(generateSurveyTokenId());
        setShowPicker(!initialCustomer);
        setCrmSearch('');
        setIsMessageEdited(false);
        setFeedback(null);
        setCopiedLink(false);
    }, [isOpen, initialCustomer]);

    useEffect(() => {
        if (!isOpen || !showPicker || crmUsers.length > 0 || crmLoading) return;
        let cancelled = false;
        setCrmLoading(true);
        setCrmError(null);
        getUsers({ items: 300 })
            .then((list) => {
                if (!cancelled) setCrmUsers(Array.isArray(list) ? list : []);
            })
            .catch(() => {
                if (!cancelled) setCrmError('دریافت لیست مشتریان CRM با خطا مواجه شد.');
            })
            .finally(() => {
                if (!cancelled) setCrmLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [isOpen, showPicker, crmUsers.length, crmLoading]);

    const surveyLinkData = useMemo(() => {
        if (!tokenId) return { url: '', tokenId: '' };
        return buildSurveyUrlForCustomer({
            customer: selectedCustomer,
            carModel,
            dealershipName,
            tokenId,
        });
    }, [selectedCustomer, carModel, dealershipName, tokenId]);

    const defaultMessage = useMemo(() => {
        const customerName = selectedCustomer?.FullName?.trim() || 'مشتری';
        const dealerLabel = dealershipName?.trim() ? `نمایندگی ${dealershipName.trim()}` : 'نمایندگی';
        const carPart = carModel.trim() ? ` خودروی «${carModel.trim()}»` : '';
        return [
            `${customerName} گرامی، سلام`,
            `از اعتماد شما به ${dealerLabel} سپاسگزاریم. لطفاً با تکمیل نظرسنجی کوتاه تحویل${carPart} (بدون نیاز به ورود)، ما را در بهبود خدمات یاری کنید:`,
            surveyLinkData.url,
        ].join('\n');
    }, [selectedCustomer?.FullName, dealershipName, carModel, surveyLinkData.url]);

    useEffect(() => {
        if (!isMessageEdited) {
            setCustomMessage(defaultMessage);
        }
    }, [defaultMessage, isMessageEdited]);

    const filteredUsers = useMemo(() => {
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

    if (!isOpen) return null;

    const handleRegenerateLink = () => {
        setTokenId(generateSurveyTokenId());
        setIsMessageEdited(false);
        setFeedback({ type: 'success', text: 'لینک یکتای جدید ساخته شد.' });
    };

    const handleCopy = async () => {
        if (!surveyLinkData.url) return;
        const ok = await copyPlainText(surveyLinkData.url);
        if (ok) {
            setCopiedLink(true);
            setFeedback({ type: 'success', text: 'لینک یکتای نظرسنجی کپی شد.' });
            setTimeout(() => setCopiedLink(false), 2000);
        } else {
            setFeedback({ type: 'error', text: 'کپی لینک انجام نشد.' });
        }
    };

    const handleShare = async () => {
        const res = await shareOrCopyText({
            title: 'لینک نظرسنجی تحویل خودرو',
            text: customMessage || defaultMessage,
            url: surveyLinkData.url,
        });
        if (res === 'shared') {
            setFeedback({ type: 'success', text: 'پنجره اشتراک‌گذاری باز شد.' });
        } else if (res === 'copied') {
            setFeedback({ type: 'success', text: 'متن و لینک نظرسنجی کپی شد.' });
        } else if (res === 'failed') {
            setFeedback({ type: 'error', text: 'اشتراک‌گذاری در این مرورگر پشتیبانی نمی‌شود.' });
        }
    };

    const handleWhatsApp = () => {
        const text = encodeURIComponent(customMessage || defaultMessage);
        const waPhone = formatWhatsAppPhone(selectedCustomer?.Number || '');
        const url = waPhone
            ? `https://wa.me/${waPhone}?text=${text}`
            : `https://wa.me/?text=${text}`;
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleTelegram = () => {
        const url = `https://t.me/share/url?url=${encodeURIComponent(
            surveyLinkData.url
        )}&text=${encodeURIComponent(customMessage || defaultMessage)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleSendSms = async () => {
        if (!selectedCustomer) {
            setFeedback({ type: 'error', text: 'ابتدا یک مشتری از لیست CRM انتخاب کنید.' });
            return;
        }
        const phone = normalizeIranMobile(selectedCustomer.Number);
        if (!isValidIranMobile(phone)) {
            setFeedback({
                type: 'error',
                text: 'شماره موبایل ثبت‌شده برای این مشتری معتبر نیست.',
            });
            return;
        }

        const text = (customMessage || defaultMessage).trim();
        setSendingSms(true);
        setFeedback(null);
        try {
            await sendSMS(phone, text);
            // Non-blocking audit note in customer's journal so staff see link was sent
            createCustomerJournal({
                content: `📨 لینک کوتاه نظرسنجی تحویل خودرو برای مشتری پیامک شد.${carModel.trim() ? `\nخودرو: ${carModel.trim()}` : ''}\nکد یکتا: ${tokenId}\nلینک: ${surveyLinkData.url}`,
                author: 'ارسال خودکار نظرسنجی',
                userId: Number(selectedCustomer.id),
                customerNumber: phone,
            }).catch(() => {
                // Ignore non-critical journal note failure
            });

            const okMsg = `لینک نظرسنجی یکتا برای ${selectedCustomer.FullName || phone} پیامک شد.`;
            setFeedback({ type: 'success', text: okMsg });
            onSent?.(okMsg);
        } catch (err: any) {
            setFeedback({
                type: 'error',
                text: err?.message || 'ارسال پیامک با خطا مواجه شد.',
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
            aria-label="ارسال لینک یکتای نظرسنجی"
            onClick={onClose}
        >
            <div
                className="relative w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
                    <div>
                        <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                            <ClipboardCheck className="w-5 h-5 text-teal-600 dark:text-teal-400" />
                            ارسال لینک یکتای نظرسنجی
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            قابل تکمیل توسط مشتری بدون نیاز به ورود — ثبت خودکار در آمار نظرسنجی CRM
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition shrink-0"
                        aria-label="بستن پنجره ارسال لینک نظرسنجی"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <div className="p-5 space-y-4">
                    {/* Selected CRM Customer Card */}
                    <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                                <Users className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                                <span className="text-xs font-black text-slate-700 dark:text-slate-200">
                                    مشتری CRM:
                                </span>
                                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                    {selectedCustomer ? selectedCustomer.FullName || 'بدون نام' : 'انتخاب نشده'}
                                </span>
                                {selectedCustomer?.Number && (
                                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0" dir="ltr">
                                        {selectedCustomer.Number}
                                    </span>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowPicker((p) => !p)}
                                className="text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline shrink-0"
                            >
                                {showPicker ? 'بستن لیست' : selectedCustomer ? 'تغییر مشتری' : 'انتخاب از CRM'}
                            </button>
                        </div>

                        {showPicker && (
                            <div className="space-y-2">
                                <div className="relative">
                                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="text"
                                        placeholder="جستجو بر اساس نام، شماره موبایل یا خودرو..."
                                        value={crmSearch}
                                        onChange={(e) => setCrmSearch(e.target.value)}
                                        className="w-full pr-9 pl-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs outline-none focus:ring-2 focus:ring-teal-500"
                                    />
                                </div>
                                {crmLoading ? (
                                    <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-500">
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        در حال بارگذاری مشتریان CRM...
                                    </div>
                                ) : crmError ? (
                                    <div className="text-xs text-rose-600 dark:text-rose-400 p-2">{crmError}</div>
                                ) : (
                                    <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                                        {filteredUsers.length === 0 ? (
                                            <div className="py-4 text-center text-xs text-slate-400">
                                                مشتری یافت نشد.
                                            </div>
                                        ) : (
                                            filteredUsers.map((u) => {
                                                const active = selectedCustomer?.id === u.id;
                                                return (
                                                    <button
                                                        key={u.id}
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedCustomer(u);
                                                            setCarModel(u.CarModel || '');
                                                            setTokenId(generateSurveyTokenId());
                                                            setIsMessageEdited(false);
                                                            setShowPicker(false);
                                                        }}
                                                        className={`w-full px-3 py-2 text-right flex items-center justify-between gap-2 transition ${
                                                            active
                                                                ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200'
                                                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                                                        }`}
                                                    >
                                                        <div className="min-w-0">
                                                            <div className="text-xs font-bold truncate">
                                                                {u.FullName || 'بدون نام'}
                                                            </div>
                                                            {u.CarModel && (
                                                                <div className="text-[10px] text-slate-500 truncate">
                                                                    {u.CarModel}
                                                                </div>
                                                            )}
                                                        </div>
                                                        <span className="text-[11px] font-mono text-slate-500 shrink-0" dir="ltr">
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

                        <div>
                            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                                مدل خودرو تحویل‌شده (اختیاری)
                            </label>
                            <input
                                type="text"
                                placeholder="مثلاً: KMC J7"
                                value={carModel}
                                onChange={(e) => {
                                    setCarModel(e.target.value);
                                    setIsMessageEdited(false);
                                }}
                                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm outline-none focus:ring-2 focus:ring-teal-500"
                            />
                        </div>
                    </div>

                    {/* Unique Shortlink Box */}
                    <div className="rounded-2xl bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/70 p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-teal-800 dark:text-teal-300">
                                لینک کوتاه یکتا • کد: <span className="font-mono" dir="ltr">{tokenId}</span>
                            </span>
                            <button
                                type="button"
                                onClick={handleRegenerateLink}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:underline"
                            >
                                <RefreshCw className="w-3.5 h-3.5" />
                                کد جدید
                            </button>
                        </div>
                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                readOnly
                                dir="ltr"
                                value={surveyLinkData.url}
                                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono rounded-xl bg-white dark:bg-slate-900 border border-teal-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 outline-none"
                            />
                            <button
                                type="button"
                                onClick={handleCopy}
                                className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition"
                            >
                                {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                {copiedLink ? 'کپی شد' : 'کپی'}
                            </button>
                        </div>
                    </div>

                    {/* Message Box */}
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                                متن پیام ارسالی
                            </label>
                            <div className="flex items-center gap-3">
                                <span className="text-[10px] font-semibold text-slate-400">
                                    {customMessage.length.toLocaleString('fa-IR')} کاراکتر
                                </span>
                                {isMessageEdited && (
                                    <button
                                        type="button"
                                        onClick={() => setIsMessageEdited(false)}
                                        className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                                    >
                                        بازنشانی متن پیش‌فرض
                                    </button>
                                )}
                            </div>
                        </div>
                        <textarea
                            rows={4}
                            value={customMessage}
                            onChange={(e) => {
                                setCustomMessage(e.target.value);
                                setIsMessageEdited(true);
                            }}
                            className="w-full p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm leading-relaxed outline-none focus:ring-2 focus:ring-teal-500"
                        />
                    </div>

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

                    <div className="space-y-2.5 pt-1">
                        <button
                            type="button"
                            onClick={handleSendSms}
                            disabled={sendingSms || !selectedCustomer}
                            className="w-full py-3 px-4 rounded-2xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-sm font-black inline-flex items-center justify-center gap-2 shadow-sm transition"
                        >
                            {sendingSms ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <MessageSquare className="w-4 h-4" />
                            )}
                            {sendingSms ? 'در حال ارسال پیامک...' : 'ارسال لینک با پیامک (SMS)'}
                        </button>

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

export default SendSurveyModal;

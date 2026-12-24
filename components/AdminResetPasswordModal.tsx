import React, { useState, useEffect } from 'react';
import {
    KeyRound,
    X,
    Eye,
    EyeOff,
    RefreshCw,
    Copy,
    Check,
    ShieldAlert,
    CheckCircle2,
    User,
    AlertCircle
} from 'lucide-react';
import Spinner from './Spinner';
import {
    hashPassword,
    setUserPasswordByAdmin,
    resolvePasswordResetRequest,
    recordUserActivity
} from '../services/api';
import type { PasswordResetRequest } from '../services/api';

export interface PasswordStrength {
    score: number; // 0..4
    label: string;
    colorClass: string;
    barClass: string;
}

export const evaluatePasswordStrength = (pwd: string): PasswordStrength => {
    if (!pwd) {
        return { score: 0, label: 'وارد نشده', colorClass: 'text-slate-400', barClass: 'bg-slate-200 dark:bg-slate-700' };
    }
    let score = 0;
    if (pwd.length >= 6) score += 1;
    if (pwd.length >= 10) score += 1;
    if (/[a-z]/.test(pwd) && /[A-Z]/.test(pwd)) score += 1;
    if (/\d/.test(pwd) && /[^a-zA-Z0-9]/.test(pwd)) score += 1;
    else if (/\d/.test(pwd) || /[^a-zA-Z0-9]/.test(pwd)) score = Math.min(3, score + 0.5);

    const rounded = Math.max(1, Math.min(4, Math.round(score)));
    if (rounded === 1) return { score: 1, label: 'ضعیف', colorClass: 'text-rose-600 dark:text-rose-400', barClass: 'bg-rose-500' };
    if (rounded === 2) return { score: 2, label: 'متوسط', colorClass: 'text-amber-600 dark:text-amber-400', barClass: 'bg-amber-500' };
    if (rounded === 3) return { score: 3, label: 'خوب', colorClass: 'text-sky-600 dark:text-sky-400', barClass: 'bg-sky-500' };
    return { score: 4, label: 'بسیار قوی', colorClass: 'text-emerald-600 dark:text-emerald-400', barClass: 'bg-emerald-500' };
};

export const generateStrongPassword = (length = 10): string => {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnpqrstuvwxyz';
    const digits = '23456789';
    const symbols = '@#$!*&';
    const all = upper + lower + digits + symbols;

    const getRand = (max: number) => {
        if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
            const arr = new Uint32Array(1);
            crypto.getRandomValues(arr);
            return arr[0] % max;
        }
        return Math.floor(Math.random() * max);
    };

    const chars = [
        upper[getRand(upper.length)],
        lower[getRand(lower.length)],
        digits[getRand(digits.length)],
        symbols[getRand(symbols.length)]
    ];
    while (chars.length < length) {
        chars.push(all[getRand(all.length)]);
    }
    // Fisher-Yates shuffle
    for (let i = chars.length - 1; i > 0; i--) {
        const j = getRand(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
};

export interface AdminResetPasswordTarget {
    id?: number | string;
    username: string;
    fullName?: string;
    roleTitle?: string;
    mobile?: string | null;
    email?: string | null;
}

interface AdminResetPasswordModalProps {
    isOpen: boolean;
    onClose: () => void;
    user: AdminResetPasswordTarget | null;
    resetRequest?: PasswordResetRequest | null;
    onSuccess?: (message: string) => void;
    onError?: (message: string) => void;
}

const AdminResetPasswordModal: React.FC<AdminResetPasswordModalProps> = ({
    isOpen,
    onClose,
    user,
    resetRequest,
    onSuccess,
    onError
}) => {
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(true);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [doneCredentials, setDoneCredentials] = useState<{ username: string; password: string } | null>(null);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setNewPassword('');
            setConfirmPassword('');
            setShowPassword(true);
            setErrorMsg(null);
            setDoneCredentials(null);
            setCopied(false);
        }
    }, [isOpen, user?.username]);

    if (!isOpen || !user) return null;

    const strength = evaluatePasswordStrength(newPassword);

    const handleGenerate = () => {
        const generated = generateStrongPassword(10);
        setNewPassword(generated);
        setConfirmPassword(generated);
        setShowPassword(true);
        setErrorMsg(null);
    };

    const handleCopyText = async (text: string) => {
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            // ignore
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorMsg(null);

        if (!newPassword.trim()) {
            setErrorMsg('لطفا رمز عبور جدید را وارد کنید یا از دکمه تولید تصادفی استفاده نمایید.');
            return;
        }
        if (newPassword.length < 6) {
            setErrorMsg('رمز عبور باید حداقل ۶ کاراکتر باشد.');
            return;
        }
        if (newPassword !== confirmPassword) {
            setErrorMsg('رمز عبور جدید و تکرار آن مطابقت ندارند.');
            return;
        }

        setIsSubmitting(true);
        try {
            const passwordHash = await hashPassword(newPassword);
            const numericId = typeof user.id === 'number' ? user.id : undefined;

            await setUserPasswordByAdmin(numericId, user.username, passwordHash);

            if (resetRequest?.id) {
                try {
                    const currentAdmin = localStorage.getItem('currentUsername') || 'مدیر سیستم';
                    await resolvePasswordResetRequest(resetRequest.id, currentAdmin, `رمز جدید برای ${user.username} تعریف شد.`);
                } catch (reqErr) {
                    console.warn('Could not mark reset request resolved:', reqErr);
                }
            }

            recordUserActivity(`ریست رمز عبور کاربر ${user.username}`);
            setDoneCredentials({ username: user.username, password: newPassword });
            onSuccess?.(`رمز عبور کاربر «${user.fullName || user.username}» با موفقیت بازنشانی شد.`);
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'خطا در بازنشانی رمز عبور کاربر روی سرور.';
            setErrorMsg(msg);
            onError?.(msg);
        } finally {
            setIsSubmitting(false);
        }
    };

    const shareMessage = doneCredentials
        ? `اطلاعات جدید ورود به سامانه AutoLead:\nنام کاربری: ${doneCredentials.username}\nرمز عبور جدید: ${doneCredentials.password}\n\nلطفاً پس از ورود، از بخش «پروفایل من» رمز عبور خود را تغییر دهید.`
        : '';

    return (
        <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs flex justify-center items-center z-[60] p-4"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-850 rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden animate-in fade-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                <header className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-amber-50/60 dark:bg-amber-950/20">
                    <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-amber-500 text-white rounded-2xl shadow-sm shadow-amber-500/30">
                            <KeyRound className="w-5 h-5" />
                        </div>
                        <div>
                            <h3 className="font-black text-base text-slate-800 dark:text-white">
                                ریست و تعیین رمز عبور جدید
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                تنظیم مستقیم رمز جدید توسط مدیر سیستم
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl"
                        aria-label="بستن"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </header>

                <div className="p-6 space-y-5">
                    {/* User Identity Card */}
                    <div className="flex items-center gap-3 p-3.5 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200/70 dark:border-slate-800">
                        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-sky-600 text-white font-black text-base flex items-center justify-center shrink-0">
                            {user.fullName ? user.fullName.charAt(0) : (user.username ? user.username.charAt(0).toUpperCase() : <User className="w-5 h-5" />)}
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="font-black text-sm text-slate-800 dark:text-white truncate">
                                {user.fullName || user.username}
                            </p>
                            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                                @{user.username}
                            </p>
                        </div>
                        {user.roleTitle && (
                            <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                                {user.roleTitle}
                            </span>
                        )}
                    </div>

                    {resetRequest && (
                        <div className="p-3 bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-xl text-xs text-sky-800 dark:text-sky-200 space-y-1">
                            <p className="font-bold">پاسخ به درخواست فراموشی رمز عبور:</p>
                            {resetRequest.contactInfo && <p>اطلاعات تماس: {resetRequest.contactInfo}</p>}
                            {resetRequest.reason && <p className="text-[11px] opacity-80">توضیح: {resetRequest.reason}</p>}
                        </div>
                    )}

                    {doneCredentials ? (
                        <div className="space-y-4">
                            <div className="p-4 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-center space-y-2">
                                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                                <p className="font-black text-sm text-emerald-800 dark:text-emerald-300">
                                    رمز عبور جدید با موفقیت ثبت شد
                                </p>
                                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                                    کاربر هم‌اکنون می‌تواند با اطلاعات زیر وارد سامانه شود.
                                </p>
                            </div>

                            <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                                <div className="flex items-center justify-between">
                                    <span className="text-slate-500">نام کاربری:</span>
                                    <span className="font-mono font-bold text-slate-800 dark:text-white" dir="ltr">
                                        {doneCredentials.username}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-slate-500">رمز عبور جدید:</span>
                                    <span className="font-mono font-black text-amber-600 dark:text-amber-400 select-all" dir="ltr">
                                        {doneCredentials.password}
                                    </span>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => handleCopyText(shareMessage)}
                                    className="flex-1 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                                >
                                    {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                    <span>{copied ? 'کپی شد!' : 'کپی متن ارسال به کاربر'}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="px-5 py-2.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-white rounded-xl font-bold text-xs"
                                >
                                    بستن
                                </button>
                            </div>
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div className="flex items-center justify-between">
                                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                    رمز عبور جدید
                                </label>
                                <button
                                    type="button"
                                    onClick={handleGenerate}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    <span>تولید رمز تصادفی امن</span>
                                </button>
                            </div>

                            <div className="relative">
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    value={newPassword}
                                    onChange={(e) => {
                                        setNewPassword(e.target.value);
                                        setErrorMsg(null);
                                    }}
                                    dir="ltr"
                                    placeholder="حداقل ۶ کاراکتر"
                                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-white text-sm font-mono focus:ring-2 focus:ring-amber-500 outline-none"
                                    disabled={isSubmitting}
                                    autoFocus
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword((prev) => !prev)}
                                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                                    aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                                >
                                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                            </div>

                            {newPassword && (
                                <div className="space-y-1">
                                    <div className="flex items-center justify-between text-[11px]">
                                        <span className="text-slate-500">قدرت رمز عبور:</span>
                                        <span className={`font-bold ${strength.colorClass}`}>{strength.label}</span>
                                    </div>
                                    <div className="grid grid-cols-4 gap-1 h-1.5">
                                        {[1, 2, 3, 4].map((step) => (
                                            <div
                                                key={step}
                                                className={`rounded-full transition-colors ${
                                                    step <= strength.score ? strength.barClass : 'bg-slate-200 dark:bg-slate-700'
                                                }`}
                                            />
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div>
                                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                                    تکرار رمز عبور جدید
                                </label>
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    value={confirmPassword}
                                    onChange={(e) => {
                                        setConfirmPassword(e.target.value);
                                        setErrorMsg(null);
                                    }}
                                    dir="ltr"
                                    placeholder="رمز عبور جدید را مجدداً وارد کنید"
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-white text-sm font-mono focus:ring-2 focus:ring-amber-500 outline-none"
                                    disabled={isSubmitting}
                                />
                            </div>

                            {errorMsg && (
                                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-start gap-2">
                                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                    <span>{errorMsg}</span>
                                </div>
                            )}

                            <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/40 text-[11px] text-amber-800 dark:text-amber-300">
                                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                                <span>
                                    پس از ثبت، رمز عبور قبلی کاربر بلافاصله جایگزین شده و می‌توانید متن حاوی رمز جدید را کپی کنید.
                                </span>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="px-4 py-2.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs font-bold"
                                    disabled={isSubmitting}
                                >
                                    انصراف
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="px-6 py-2.5 bg-amber-500 hover:bg-amber-600 disabled:bg-amber-300 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 min-w-[140px] shadow-md shadow-amber-500/20 transition-all"
                                >
                                    {isSubmitting ? <Spinner /> : (
                                        <>
                                            <KeyRound className="w-4 h-4" />
                                            <span>ثبت رمز عبور جدید</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
};

export default AdminResetPasswordModal;

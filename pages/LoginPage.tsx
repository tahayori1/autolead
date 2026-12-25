
import React, { useState, useEffect } from 'react';
import { login, createUserAccount, submitPasswordResetRequest } from '../services/api';
import type { PasswordResetRequest } from '../services/api';
import PwaInstallModal from '../components/PwaInstallModal';
import IntranetServerConfigModal from '../components/IntranetServerConfigModal';
import { sha256Hex } from '../utils/runtimeConfig';
import { Eye, EyeOff, KeyRound, X, CheckCircle2, Copy, Check, AlertCircle, ArrowRight } from 'lucide-react';

interface LoginPageProps {
    onLoginSuccess: (token: string, id: number, remember: boolean) => void;
    onBackToHome?: () => void;
}

const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess, onBackToHome }) => {
    const [isLoginView, setIsLoginView] = useState(true);
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [rememberMe, setRememberMe] = useState(() => localStorage.getItem('rememberMe') === 'true');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [showInstallModal, setShowInstallModal] = useState(false);
    const [showServerConfigModal, setShowServerConfigModal] = useState(false);

    // Forgot Password Modal State
    const [showForgotModal, setShowForgotModal] = useState(false);
    const [forgotUsername, setForgotUsername] = useState('');
    const [forgotFullName, setForgotFullName] = useState('');
    const [forgotContact, setForgotContact] = useState('');
    const [forgotReason, setForgotReason] = useState('');
    const [forgotLoading, setForgotLoading] = useState(false);
    const [forgotError, setForgotError] = useState<string | null>(null);
    const [forgotResult, setForgotResult] = useState<PasswordResetRequest | null>(null);
    const [copiedForgot, setCopiedForgot] = useState(false);

    useEffect(() => {
        const isStandalone = window.matchMedia('(display-mode: standalone)').matches;
        const wasDismissed = sessionStorage.getItem('pwaInstallModalDismissed') === 'true';
        
        if (!isStandalone && !wasDismissed) {
            const timer = setTimeout(() => {
                setShowInstallModal(true);
            }, 2000);
            return () => clearTimeout(timer);
        }
    }, []);

    const hashPassword = async (pwd: string): Promise<string> => {
        return sha256Hex(pwd);
    };

    const handleLoginSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!username.trim() || !password) {
            setError('نام کاربری و رمز عبور الزامی است.');
            return;
        }
        setLoading(true);
        setError(null);
        setSuccessMessage(null);
        try {
            const hashedPassword = await hashPassword(password);
            const response = await login(username.trim(), hashedPassword);
            if (response.token && response.id) {
                onLoginSuccess(response.token, response.id, rememberMe);
            } else {
                setError('خطا در ورود: توکن یا شناسه کاربر دریافت نشد.');
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'یک خطای ناشناخته رخ داد.');
        } finally {
            setLoading(false);
        }
    };

    const handleSignUpSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!username.trim() || !password || !confirmPassword) {
            setError('تمام فیلدها الزامی است.');
            return;
        }
        if (password.length < 6) {
            setError('رمز عبور باید حداقل ۶ کاراکتر باشد.');
            return;
        }
        if (password !== confirmPassword) {
            setError('رمزهای عبور مطابقت ندارند.');
            return;
        }
        setLoading(true);
        setError(null);
        setSuccessMessage(null);
        try {
            const hashedPassword = await hashPassword(password);
            await createUserAccount(username.trim(), hashedPassword);
            setSuccessMessage('کاربر جدید با موفقیت ایجاد شد. اکنون می‌توانید وارد شوید.');
            setIsLoginView(true);
            setPassword('');
            setConfirmPassword('');
        } catch (err) {
            setError(err instanceof Error ? err.message : 'یک خطای ناشناخته رخ داد.');
        } finally {
            setLoading(false);
        }
    };

    const openForgotPasswordModal = () => {
        setForgotUsername(username.trim());
        setForgotFullName('');
        setForgotContact('');
        setForgotReason('');
        setForgotError(null);
        setForgotResult(null);
        setCopiedForgot(false);
        setShowForgotModal(true);
    };

    const handleForgotSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setForgotError(null);
        if (!forgotUsername.trim()) {
            setForgotError('لطفاً نام کاربری خود را وارد کنید.');
            return;
        }
        setForgotLoading(true);
        try {
            const req = await submitPasswordResetRequest({
                username: forgotUsername.trim(),
                fullName: forgotFullName.trim() || undefined,
                contactInfo: forgotContact.trim() || undefined,
                reason: forgotReason.trim() || undefined
            });
            setForgotResult(req);
        } catch (err) {
            setForgotError(err instanceof Error ? err.message : 'خطا در ثبت درخواست بازیابی رمز عبور.');
        } finally {
            setForgotLoading(false);
        }
    };

    const handleCopyForgotMessage = async () => {
        if (!forgotResult) return;
        const msg = [
            'درخواست بازیابی رمز عبور - سامانه AutoLead',
            `کد پیگیری: ${forgotResult.trackingCode}`,
            `نام کاربری: ${forgotResult.username}`,
            forgotResult.fullName ? `نام و نام خانوادگی: ${forgotResult.fullName}` : '',
            forgotResult.contactInfo ? `اطلاعات تماس: ${forgotResult.contactInfo}` : '',
            forgotResult.reason ? `توضیحات: ${forgotResult.reason}` : ''
        ].filter(Boolean).join('\n');

        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(msg);
            } else {
                const ta = document.createElement('textarea');
                ta.value = msg;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            setCopiedForgot(true);
            setTimeout(() => setCopiedForgot(false), 2000);
        } catch {
            // ignore
        }
    };

    const toggleView = () => {
        setIsLoginView(!isLoginView);
        setUsername('');
        setPassword('');
        setConfirmPassword('');
        setError(null);
        setSuccessMessage(null);
    };
    
    const handleRememberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const isChecked = e.target.checked;
        setRememberMe(isChecked);
        localStorage.setItem('rememberMe', String(isChecked));
    };

    const title = isLoginView ? 'ورود به سامانه' : 'ایجاد حساب کاربری جدید';
    const subTitle = isLoginView ? 'لطفا برای ورود اطلاعات خود را وارد کنید' : 'برای ایجاد حساب کاربری، فرم زیر را تکمیل کنید';

    return (
        <div className="relative bg-slate-100 dark:bg-slate-900 min-h-screen flex flex-col justify-center items-center p-4 transition-colors duration-300">
            {onBackToHome && (
                <button
                    type="button"
                    onClick={onBackToHome}
                    className="absolute top-4 right-4 flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shadow-sm text-xs font-bold transition"
                >
                    <ArrowRight className="w-4 h-4" />
                    <span>بازگشت به وب‌سایت</span>
                </button>
            )}
            <div className="w-full max-w-sm">
                <div className="text-center mb-8">
                     <h1 className="text-3xl font-bold text-sky-700 dark:text-sky-500">AutoLead</h1>
                     <p className="text-slate-500 dark:text-slate-400 mt-2">{subTitle}</p>
                </div>
                <div className="bg-white dark:bg-slate-800 p-8 rounded-2xl shadow-lg transition-colors duration-300">
                    <h2 className="text-xl font-semibold text-center text-slate-700 dark:text-slate-200 mb-6">{title}</h2>

                    {successMessage && (
                        <div className="bg-green-100 border border-green-400 text-green-700 px-4 py-3 rounded-lg text-center text-sm mb-4" role="alert">
                            <p>{successMessage}</p>
                        </div>
                    )}
                    
                    {error && (
                        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded-lg text-center text-sm mb-4" role="alert">
                            <p>{error}</p>
                        </div>
                    )}

                    <form onSubmit={isLoginView ? handleLoginSubmit : handleSignUpSubmit} className="space-y-5">
                        <div>
                            <label htmlFor="username" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                                نام کاربری
                            </label>
                            <input
                                id="username"
                                type="text"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                required
                                className="w-full px-4 py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition"
                                disabled={loading}
                                aria-label="Username"
                                dir="ltr"
                                autoComplete="username"
                            />
                        </div>
                        <div>
                             <div className="flex items-center justify-between mb-2">
                                <label htmlFor="password" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                                    رمز عبور
                                </label>
                                {isLoginView && (
                                    <button
                                        type="button"
                                        onClick={openForgotPasswordModal}
                                        className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
                                    >
                                        فراموشی رمز عبور؟
                                    </button>
                                )}
                             </div>
                             <div className="relative">
                                <input
                                    id="password"
                                    type={showPassword ? 'text' : 'password'}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    required
                                    className="w-full pl-10 pr-4 py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition"
                                    disabled={loading}
                                    aria-label="Password"
                                    dir="ltr"
                                    autoComplete={isLoginView ? 'current-password' : 'new-password'}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(prev => !prev)}
                                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                                    aria-label={showPassword ? 'مخفی کردن رمز عبور' : 'نمایش رمز عبور'}
                                >
                                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                             </div>
                        </div>
                        {!isLoginView && (
                             <div>
                                <label htmlFor="confirmPassword" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                                    تکرار رمز عبور
                                </label>
                                <input
                                    id="confirmPassword"
                                    type={showPassword ? 'text' : 'password'}
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    required
                                    className="w-full px-4 py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 focus:border-sky-500 outline-none transition"
                                    disabled={loading}
                                    aria-label="Confirm Password"
                                    dir="ltr"
                                    autoComplete="new-password"
                                />
                            </div>
                        )}
                         {isLoginView && (
                            <div className="flex items-center">
                                <input
                                    id="remember-me"
                                    name="remember-me"
                                    type="checkbox"
                                    checked={rememberMe}
                                    onChange={handleRememberChange}
                                    className="h-4 w-4 text-sky-600 focus:ring-sky-500 border-slate-300 rounded ml-2"
                                />
                                <label htmlFor="remember-me" className="text-sm text-slate-600 dark:text-slate-400">
                                    مرا به خاطر بسپار
                                </label>
                            </div>
                        )}
                        <div>
                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full flex justify-center items-center gap-2 bg-sky-600 text-white font-semibold px-6 py-3 rounded-lg hover:bg-sky-700 transition-colors duration-300 shadow disabled:bg-sky-400 disabled:cursor-not-allowed"
                            >
                                {loading ? (
                                    <>
                                        <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                                        <span>در حال پردازش...</span>
                                    </>
                                ) : (
                                    isLoginView ? 'ورود' : 'ایجاد حساب'
                                )}
                            </button>
                        </div>
                    </form>
                     <div className="text-center mt-6">
                        <button onClick={toggleView} className="text-sm text-sky-600 dark:text-sky-400 hover:text-sky-800 dark:hover:text-sky-300 hover:underline">
                            {isLoginView ? 'حساب کاربری ندارید؟ ایجاد کنید' : 'حساب کاربری دارید؟ وارد شوید'}
                        </button>
                    </div>
                    <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-700 text-center">
                        <button
                            type="button"
                            onClick={() => setShowServerConfigModal(true)}
                            className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
                        >
                            <span>تنظیمات اتصال سرور / اینترانت</span>
                        </button>
                    </div>
                </div>
                 <footer className="text-center mt-8 text-slate-500 dark:text-slate-500 text-sm">
                    &copy; {new Date().getFullYear()} Hoseini Khodro. All rights reserved.
                </footer>
            </div>

            {/* Forgot Password Modal */}
            {showForgotModal && (
                <div
                    className="fixed inset-0 bg-black/60 backdrop-blur-xs flex justify-center items-center z-50 p-4"
                    onClick={() => setShowForgotModal(false)}
                >
                    <div
                        className="bg-white dark:bg-slate-800 rounded-2xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <header className="p-5 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between bg-sky-50/70 dark:bg-sky-950/30">
                            <div className="flex items-center gap-2.5">
                                <div className="p-2 bg-sky-600 text-white rounded-xl">
                                    <KeyRound className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-slate-800 dark:text-white text-base">
                                        بازیابی / فراموشی رمز عبور
                                    </h3>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                        ثبت درخواست بازنشانی رمز عبور برای مدیر سیستم
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowForgotModal(false)}
                                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg"
                                aria-label="بستن"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </header>

                        <div className="p-6">
                            {forgotResult ? (
                                <div className="space-y-4">
                                    <div className="p-4 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-xl text-center space-y-2">
                                        <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                                        <p className="font-bold text-sm text-emerald-800 dark:text-emerald-300">
                                            درخواست شما با موفقیت ثبت شد
                                        </p>
                                        <p className="text-xs text-emerald-700 dark:text-emerald-400 leading-relaxed">
                                            این درخواست در پنل «مدیریت دسترسی کاربران» برای مدیر سیستم نمایش داده می‌شود تا رمز عبور جدید برای شما تنظیم گردد.
                                        </p>
                                    </div>

                                    <div className="p-3.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
                                        <div className="flex justify-between">
                                            <span className="text-slate-500">کد پیگیری:</span>
                                            <span className="font-mono font-bold text-sky-600 dark:text-sky-400" dir="ltr">
                                                {forgotResult.trackingCode}
                                            </span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-500">نام کاربری:</span>
                                            <span className="font-mono font-bold text-slate-800 dark:text-white" dir="ltr">
                                                {forgotResult.username}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={handleCopyForgotMessage}
                                            className="flex-1 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5"
                                        >
                                            {copiedForgot ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                            <span>{copiedForgot ? 'کپی شد!' : 'کپی متن برای ارسال به مدیر'}</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setShowForgotModal(false)}
                                            className="px-4 py-2.5 bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-white rounded-xl font-bold text-xs"
                                        >
                                            بستن
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <form onSubmit={handleForgotSubmit} className="space-y-4">
                                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                        نام کاربری خود را وارد کنید تا درخواست ریست رمز عبور برای مدیر سیستم ثبت شود.
                                    </p>

                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                                            نام کاربری (الزامی)
                                        </label>
                                        <input
                                            type="text"
                                            value={forgotUsername}
                                            onChange={(e) => setForgotUsername(e.target.value)}
                                            required
                                            dir="ltr"
                                            placeholder="username"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm font-mono focus:ring-2 focus:ring-sky-500 outline-none"
                                            disabled={forgotLoading}
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                                            نام و نام خانوادگی (اختیاری)
                                        </label>
                                        <input
                                            type="text"
                                            value={forgotFullName}
                                            onChange={(e) => setForgotFullName(e.target.value)}
                                            placeholder="مثال: علی محمدی"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-sky-500 outline-none"
                                            disabled={forgotLoading}
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                                            شماره موبایل یا ایمیل (جهت دریافت رمز جدید)
                                        </label>
                                        <input
                                            type="text"
                                            value={forgotContact}
                                            onChange={(e) => setForgotContact(e.target.value)}
                                            dir="ltr"
                                            placeholder="0912... / user@domain.com"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-sky-500 outline-none"
                                            disabled={forgotLoading}
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                                            توضیحات (اختیاری)
                                        </label>
                                        <textarea
                                            value={forgotReason}
                                            onChange={(e) => setForgotReason(e.target.value)}
                                            rows={2}
                                            placeholder="توضیح کوتاه برای مدیر سیستم..."
                                            className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-sky-500 outline-none"
                                            disabled={forgotLoading}
                                        />
                                    </div>

                                    {forgotError && (
                                        <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
                                            <AlertCircle className="w-4 h-4 shrink-0" />
                                            <span>{forgotError}</span>
                                        </div>
                                    )}

                                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-700">
                                        <button
                                            type="button"
                                            onClick={() => setShowForgotModal(false)}
                                            className="px-4 py-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-xs font-bold"
                                            disabled={forgotLoading}
                                        >
                                            انصراف
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={forgotLoading}
                                            className="px-5 py-2.5 bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 text-white font-bold rounded-xl text-xs flex items-center gap-2"
                                        >
                                            {forgotLoading ? 'در حال ثبت...' : 'ارسال درخواست بازیابی'}
                                        </button>
                                    </div>
                                </form>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <PwaInstallModal isOpen={showInstallModal} onClose={() => setShowInstallModal(false)} />
            <IntranetServerConfigModal isOpen={showServerConfigModal} onClose={() => setShowServerConfigModal(false)} />
        </div>
    );
};

export default LoginPage;

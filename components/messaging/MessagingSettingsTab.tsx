import React, { useEffect, useState } from 'react';
import {
    saveMessagingConfig,
    sendBaleBotChatMessage,
    testBaleBotConnection,
    type MessagingConfigPublic,
    type SmsProviderType
} from '../../services/messagingClient';
import {
    Bot,
    CheckCircle2,
    KeyRound,
    Loader2,
    MessageSquare,
    Save,
    Send,
    ShieldCheck,
    XCircle
} from 'lucide-react';

interface MessagingSettingsTabProps {
    config: MessagingConfigPublic | null;
    isAdmin: boolean;
    onSaved: (next: MessagingConfigPublic) => void;
    onToast: (message: string, type: 'success' | 'error') => void;
}

export const MessagingSettingsTab: React.FC<MessagingSettingsTabProps> = ({
    config,
    isAdmin,
    onSaved,
    onToast
}) => {
    const [safirApiKey, setSafirApiKey] = useState('');
    const [safirBotId, setSafirBotId] = useState('');
    const [secondaryBotId, setSecondaryBotId] = useState('');
    const [botToken, setBotToken] = useState('');
    const [smsProvider, setSmsProvider] = useState<SmsProviderType>('kavenegar');
    const [smsApiUrl, setSmsApiUrl] = useState('');
    const [smsApiKey, setSmsApiKey] = useState('');
    const [smsSender, setSmsSender] = useState('');
    const [smsOtpPatternCode, setSmsOtpPatternCode] = useState('');
    const [otpEnabled, setOtpEnabled] = useState(true);
    const [otpBaleEnabled, setOtpBaleEnabled] = useState(true);
    const [otpSmsEnabled, setOtpSmsEnabled] = useState(true);
    const [otpDefaultChannel, setOtpDefaultChannel] = useState<'bale' | 'sms'>('bale');
    const [otpTtlSeconds, setOtpTtlSeconds] = useState(120);

    const [saving, setSaving] = useState(false);
    const [testingBot, setTestingBot] = useState(false);
    const [botTestInfo, setBotTestInfo] = useState<{ ok: boolean; text: string } | null>(null);
    const [testChatId, setTestChatId] = useState('');
    const [testChatText, setTestChatText] = useState('سلام! این یک پیام تستی از ربات بله AutoLead است.');
    const [sendingChatTest, setSendingChatTest] = useState(false);

    useEffect(() => {
        if (!config) return;
        setSafirBotId(config.safirBotId ? String(config.safirBotId) : '');
        setSecondaryBotId(config.secondaryBotId ? String(config.secondaryBotId) : '');
        setSmsProvider(config.smsProvider || 'kavenegar');
        setSmsApiUrl(config.smsApiUrl || '');
        setSmsSender(config.smsSender || '');
        setSmsOtpPatternCode(config.smsOtpPatternCode || '');
        setOtpEnabled(config.otpEnabled);
        setOtpBaleEnabled(config.otpBaleEnabled);
        setOtpSmsEnabled(config.otpSmsEnabled);
        setOtpDefaultChannel(config.otpDefaultChannel || 'bale');
        setOtpTtlSeconds(config.otpTtlSeconds || 120);
    }, [config]);

    if (!isAdmin) {
        return (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                تنظیمات اتصال ربات بله، پنل پیامکی و OTP فقط توسط مدیر سیستم قابل مشاهده و تغییر است.
            </div>
        );
    }

    const handleSave = async () => {
        try {
            setSaving(true);
            const res = await saveMessagingConfig({
                ...(safirApiKey.trim() ? { safirApiKey: safirApiKey.trim() } : {}),
                safirBotId: safirBotId.trim() || undefined,
                secondaryBotId: secondaryBotId.trim(),
                ...(botToken.trim() ? { botToken: botToken.trim() } : {}),
                smsProvider,
                smsApiUrl: smsApiUrl.trim(),
                ...(smsApiKey.trim() ? { smsApiKey: smsApiKey.trim() } : {}),
                smsSender: smsSender.trim(),
                smsOtpPatternCode: smsOtpPatternCode.trim(),
                otpEnabled,
                otpBaleEnabled,
                otpSmsEnabled,
                otpDefaultChannel,
                otpTtlSeconds
            });
            setSafirApiKey('');
            setBotToken('');
            setSmsApiKey('');
            onSaved(res.config);
            onToast('تنظیمات اتصال ربات بله، پنل پیامک و OTP در دیتابیس ذخیره شد.', 'success');
        } catch (err: any) {
            onToast(err?.message || 'خطا در ذخیره تنظیمات', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleTestBot = async () => {
        try {
            setTestingBot(true);
            setBotTestInfo(null);
            const res = await testBaleBotConnection(botToken.trim() || undefined);
            setBotTestInfo({
                ok: true,
                text: `اتصال موفق — نام ربات: ${res.bot.first_name || '—'} (@${res.bot.username || '—'}) | شناسه: ${res.bot.id}`
            });
            onToast('اتصال به ربات بله با موفقیت تأیید شد.', 'success');
        } catch (err: any) {
            setBotTestInfo({ ok: false, text: err?.message || 'خطا در اتصال به ربات بله' });
            onToast(err?.message || 'خطا در تست اتصال ربات بله', 'error');
        } finally {
            setTestingBot(false);
        }
    };

    const handleSendBotTestMessage = async () => {
        if (!testChatId.trim() || !testChatText.trim()) {
            onToast('شناسه چت (chat_id) و متن پیام را وارد کنید.', 'error');
            return;
        }
        try {
            setSendingChatTest(true);
            await sendBaleBotChatMessage(testChatId.trim(), testChatText.trim(), 'تست ربات بله');
            onToast('پیام تستی با ربات بله ارسال شد.', 'success');
        } catch (err: any) {
            onToast(err?.message || 'خطا در ارسال پیام تستی', 'error');
        } finally {
            setSendingChatTest(false);
        }
    };

    return (
        <div className="space-y-4 text-xs">
            {/* Security Note */}
            <div className="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 flex items-center gap-2.5 text-sky-800 dark:text-sky-200">
                <ShieldCheck className="w-5 h-5 shrink-0 text-sky-600" />
                <span>
                    تمامی کلیدهای دسترسی و توکن‌های ربات فقط در سمت سرور ذخیره می‌شوند و هرگز به صورت خام به مرورگر ارسال نمی‌گردند. برای جایگزینی کلید جدید، مقدار را در کادر مربوطه وارد کرده و ذخیره کنید.
                </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Bale Safir v3 & Bale Bot API Card */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700">
                        <div className="flex items-center gap-2">
                            <div className="w-9 h-9 rounded-xl bg-violet-100 dark:bg-violet-900/40 text-violet-600 flex items-center justify-center">
                                <Bot className="w-5 h-5" />
                            </div>
                            <div>
                                <h3 className="text-sm font-black text-slate-900 dark:text-white">پیام‌رسان بله (سفیر v3 و ربات)</h3>
                                <p className="text-[11px] text-slate-500">ارسال تکی، انبوه، OTP و اتصال مستقیم ربات</p>
                            </div>
                        </div>
                        <span
                            className={`px-2.5 py-1 rounded-xl text-[10.5px] font-bold ${
                                config?.safirConfigured
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                    : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                            }`}
                        >
                            {config?.safirConfigured ? 'سفیر متصل' : 'نیازمند تنظیم'}
                        </span>
                    </div>

                    <div className="space-y-3">
                        <div>
                            <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                                کلید دسترسی سفیر بله (api-access-key)
                                {config?.hasSafirApiKey && (
                                    <span className="mr-2 text-[10.5px] text-emerald-600 font-mono">
                                        [ذخیره شده: {config.safirApiKeyHint}]
                                    </span>
                                )}
                            </label>
                            <input
                                type="password"
                                dir="ltr"
                                value={safirApiKey}
                                onChange={(e) => setSafirApiKey(e.target.value)}
                                placeholder={config?.hasSafirApiKey ? 'برای تغییر کلید جدید را وارد کنید' : 'مقدار api-access-key'}
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                            />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                                    شناسه ربات اصلی سفیر (bot_id)
                                </label>
                                <input
                                    type="number"
                                    dir="ltr"
                                    value={safirBotId}
                                    onChange={(e) => setSafirBotId(e.target.value)}
                                    placeholder="مثلاً 49108418"
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                                />
                            </div>
                            <div>
                                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                                    شناسه ربات دوم (اختیاری)
                                </label>
                                <input
                                    type="number"
                                    dir="ltr"
                                    value={secondaryBotId}
                                    onChange={(e) => setSecondaryBotId(e.target.value)}
                                    placeholder="اختیاری"
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                                />
                            </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 dark:border-slate-700 space-y-2.5">
                            <label className="block font-bold text-slate-700 dark:text-slate-300">
                                توکن ربات بله (Bale Bot API — tapi.bale.ai)
                                {config?.hasBotToken && (
                                    <span className="mr-2 text-[10.5px] text-emerald-600 font-mono">
                                        [ذخیره شده: {config.botTokenHint}]
                                    </span>
                                )}
                            </label>
                            <div className="flex gap-2">
                                <input
                                    type="password"
                                    dir="ltr"
                                    value={botToken}
                                    onChange={(e) => setBotToken(e.target.value)}
                                    placeholder="123456789:ABCDEF..."
                                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                                />
                                <button
                                    type="button"
                                    onClick={() => void handleTestBot()}
                                    disabled={testingBot}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                                >
                                    {testingBot && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                    <span>تست ربات (getMe)</span>
                                </button>
                            </div>
                            {botTestInfo && (
                                <div
                                    className={`p-2.5 rounded-xl flex items-center gap-2 font-bold ${
                                        botTestInfo.ok
                                            ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                            : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                                    }`}
                                >
                                    {botTestInfo.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                                    <span>{botTestInfo.text}</span>
                                </div>
                            )}

                            {/* Direct chat_id test via Bot API */}
                            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 space-y-2">
                                <div className="font-bold text-slate-600 dark:text-slate-300">
                                    ارسال تست مستقیم با ربات بله (بر اساس chat_id)
                                </div>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        dir="ltr"
                                        value={testChatId}
                                        onChange={(e) => setTestChatId(e.target.value)}
                                        placeholder="chat_id"
                                        className="w-32 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                                    />
                                    <input
                                        type="text"
                                        value={testChatText}
                                        onChange={(e) => setTestChatText(e.target.value)}
                                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => void handleSendBotTestMessage()}
                                        disabled={sendingChatTest}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold cursor-pointer disabled:opacity-60"
                                    >
                                        {sendingChatTest ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                                        <span>تست</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* SMS Panel & OTP Card */}
                <div className="space-y-4">
                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700">
                            <div className="flex items-center gap-2">
                                <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 flex items-center justify-center">
                                    <MessageSquare className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black text-slate-900 dark:text-white">پنل پیامکی (SMS)</h3>
                                    <p className="text-[11px] text-slate-500">ارسال تکی، انبوه و کد تأیید پیامکی</p>
                                </div>
                            </div>
                            <span
                                className={`px-2.5 py-1 rounded-xl text-[10.5px] font-bold ${
                                    config?.smsConfigured
                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                        : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                                }`}
                            >
                                {config?.smsConfigured ? 'پنل متصل' : 'نیازمند تنظیم'}
                            </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">سرویس‌دهنده</label>
                                <select
                                    value={smsProvider}
                                    onChange={(e) => setSmsProvider(e.target.value as SmsProviderType)}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold"
                                >
                                    <option value="kavenegar">کاوه‌نگار (Kavenegar)</option>
                                    <option value="melipayamak">ملی‌پیامک (Melipayamak)</option>
                                    <option value="ippanel">آی‌پی‌پنل / فراز اس‌ام‌اس</option>
                                    <option value="custom_json">وب‌سرویس HTTPS دلخواه</option>
                                </select>
                            </div>
                            <div>
                                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">شماره فرستنده (خط)</label>
                                <input
                                    type="text"
                                    dir="ltr"
                                    value={smsSender}
                                    onChange={(e) => setSmsSender(e.target.value)}
                                    placeholder="مثلاً 2000500666"
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                                />
                            </div>
                        </div>

                        {smsProvider === 'custom_json' && (
                            <div>
                                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">آدرس وب‌سرویس (API URL)</label>
                                <input
                                    type="url"
                                    dir="ltr"
                                    value={smsApiUrl}
                                    onChange={(e) => setSmsApiUrl(e.target.value)}
                                    placeholder="https://..."
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                                />
                            </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                                    کلید API پیامک
                                    {config?.hasSmsApiKey && (
                                        <span className="mr-1 text-[10px] text-emerald-600 font-mono">
                                            [{config.smsApiKeyHint}]
                                        </span>
                                    )}
                                </label>
                                <input
                                    type="password"
                                    dir="ltr"
                                    value={smsApiKey}
                                    onChange={(e) => setSmsApiKey(e.target.value)}
                                    placeholder={config?.hasSmsApiKey ? 'تغییر کلید...' : 'API Key'}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                                />
                            </div>
                            <div>
                                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">کد پترن OTP (اختیاری)</label>
                                <input
                                    type="text"
                                    dir="ltr"
                                    value={smsOtpPatternCode}
                                    onChange={(e) => setSmsOtpPatternCode(e.target.value)}
                                    placeholder="Template / Pattern"
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                                />
                            </div>
                        </div>
                    </div>

                    {/* OTP Login Settings Card */}
                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                        <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-700">
                            <KeyRound className="w-4 h-4 text-emerald-600" />
                            <h3 className="text-sm font-black text-slate-900 dark:text-white">تنظیمات ورود با رمز یکبار مصرف (OTP)</h3>
                        </div>

                        <div className="flex flex-wrap gap-4">
                            <label className="inline-flex items-center gap-2 cursor-pointer font-bold">
                                <input
                                    type="checkbox"
                                    checked={otpEnabled}
                                    onChange={(e) => setOtpEnabled(e.target.checked)}
                                    className="rounded text-emerald-600"
                                />
                                <span>فعال‌سازی ورود با OTP</span>
                            </label>
                            <label className="inline-flex items-center gap-2 cursor-pointer font-bold">
                                <input
                                    type="checkbox"
                                    checked={otpBaleEnabled}
                                    onChange={(e) => setOtpBaleEnabled(e.target.checked)}
                                    className="rounded text-violet-600"
                                />
                                <span>ارسال OTP با بله</span>
                            </label>
                            <label className="inline-flex items-center gap-2 cursor-pointer font-bold">
                                <input
                                    type="checkbox"
                                    checked={otpSmsEnabled}
                                    onChange={(e) => setOtpSmsEnabled(e.target.checked)}
                                    className="rounded text-blue-600"
                                />
                                <span>ارسال OTP با پیامک</span>
                            </label>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">کانال پیش‌فرض OTP</label>
                                <select
                                    value={otpDefaultChannel}
                                    onChange={(e) => setOtpDefaultChannel(e.target.value as 'bale' | 'sms')}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold"
                                >
                                    <option value="bale">۱- پیام‌رسان بله</option>
                                    <option value="sms">۲- پنل پیامکی</option>
                                </select>
                            </div>
                            <div>
                                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">مدت اعتبار کد (ثانیه)</label>
                                <input
                                    type="number"
                                    min={60}
                                    max={600}
                                    value={otpTtlSeconds}
                                    onChange={(e) => setOtpTtlSeconds(Number(e.target.value || 120))}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                                />
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div className="flex justify-end">
                <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-md cursor-pointer disabled:opacity-60"
                >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    <span>ذخیره تنظیمات در دیتابیس</span>
                </button>
            </div>
        </div>
    );
};

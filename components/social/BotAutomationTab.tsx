import React, { useCallback, useEffect, useState } from 'react';
import {
    createAutoReplyRule,
    deleteAutoReplyRule,
    fetchAutoReplyRules,
    fetchOmniConfig,
    saveOmniConfig,
    testAutomationReply,
    testBaleBot,
    testTelegramBot,
    updateAutoReplyRule,
    type OmniAutoReplyRule,
    type OmniChannel,
    type OmniConfig,
} from '../../services/omnichannelClient';
import { Bot, CheckCircle2, Loader2, Play, Plus, Save, Shield, Trash2 } from 'lucide-react';

interface BotAutomationTabProps {
    isAdmin: boolean;
    showToast: (msg: string, type: 'success' | 'error') => void;
}

const ALL_CHANNELS: Array<{ id: OmniChannel; label: string }> = [
    { id: 'telegram', label: 'تلگرام' },
    { id: 'bale', label: 'بله' },
    { id: 'whatsapp', label: 'واتساپ' },
    { id: 'chatbox', label: 'چت‌باکس سایت' },
];

export const BotAutomationTab: React.FC<BotAutomationTabProps> = ({ isAdmin, showToast }) => {
    const [cfg, setCfg] = useState<OmniConfig | null>(null);
    const [rules, setRules] = useState<OmniAutoReplyRule[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);

    // Editable config fields (tokens never pre-filled from server)
    const [tgToken, setTgToken] = useState('');
    const [tgProxyUrl, setTgProxyUrl] = useState('');
    const [tgProxyEnabled, setTgProxyEnabled] = useState(false);
    const [tgPolling, setTgPolling] = useState(false);
    const [baleToken, setBaleToken] = useState('');
    const [balePolling, setBalePolling] = useState(false);

    const [autoReplyEnabled, setAutoReplyEnabled] = useState(true);
    const [aiEnabled, setAiEnabled] = useState(false);
    const [aiPrompt, setAiPrompt] = useState('');
    const [aiIncludeInv, setAiIncludeInv] = useState(true);
    const [aiIncludePrices, setAiIncludePrices] = useState(true);
    const [aiChannels, setAiChannels] = useState<string[]>(['telegram', 'bale', 'whatsapp', 'chatbox']);

    const [globalEnabled, setGlobalEnabled] = useState(false);
    const [globalMsg, setGlobalMsg] = useState('');
    const [globalStartH, setGlobalStartH] = useState<string>('');
    const [globalEndH, setGlobalEndH] = useState<string>('');

    const [testingTg, setTestingTg] = useState(false);
    const [testingBale, setTestingBale] = useState(false);

    // New rule form
    const [rName, setRName] = useState('');
    const [rChannel, setRChannel] = useState('all');
    const [rMatch, setRMatch] = useState<'equals' | 'contains' | 'starts_with' | 'all'>('contains');
    const [rKeyword, setRKeyword] = useState('');
    const [rReply, setRReply] = useState('');
    const [rInv, setRInv] = useState(false);
    const [rPrices, setRPrices] = useState(false);
    const [addingRule, setAddingRule] = useState(false);

    // Simulator
    const [simText, setSimText] = useState('');
    const [simChannel, setSimChannel] = useState<OmniChannel>('telegram');
    const [simLoading, setSimLoading] = useState(false);
    const [simResult, setSimResult] = useState<{ matched: boolean; result: { reply: string; source: string; ruleName?: string } | null } | null>(null);

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [c, rs] = await Promise.all([fetchOmniConfig(), fetchAutoReplyRules()]);
            setCfg(c);
            setTgProxyUrl(c.telegramProxyUrl || '');
            setTgProxyEnabled(c.telegramProxyEnabled);
            setTgPolling(c.telegramPollingEnabled);
            setBalePolling(c.balePollingEnabled);
            setAutoReplyEnabled(c.autoReplyEnabled);
            setAiEnabled(c.aiEnabled);
            setAiPrompt(c.aiSystemPrompt || '');
            setAiIncludeInv(c.aiIncludeInventory);
            setAiIncludePrices(c.aiIncludePrices);
            setAiChannels(c.aiChannels?.length ? c.aiChannels : ['telegram', 'bale', 'whatsapp', 'chatbox']);
            setGlobalEnabled(c.globalOverrideEnabled);
            setGlobalMsg(c.globalOverrideMessage || '');
            setGlobalStartH(c.globalOverrideStartHour !== null && c.globalOverrideStartHour !== undefined ? String(c.globalOverrideStartHour) : '');
            setGlobalEndH(c.globalOverrideEndHour !== null && c.globalOverrideEndHour !== undefined ? String(c.globalOverrideEndHour) : '');
            setRules(Array.isArray(rs) ? rs : []);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در بارگذاری تنظیمات', 'error');
        } finally {
            setLoading(false);
        }
    }, [showToast]);

    useEffect(() => {
        void loadAll();
    }, [loadAll]);

    const handleSaveConfig = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!isAdmin) return;
        setSaving(true);
        try {
            await saveOmniConfig({
                telegramBotToken: tgToken.trim() || undefined,
                telegramProxyUrl: tgProxyUrl.trim(),
                telegramProxyEnabled: tgProxyEnabled,
                telegramPollingEnabled: tgPolling,
                baleBotToken: baleToken.trim() || undefined,
                balePollingEnabled: balePolling,
                autoReplyEnabled,
                aiEnabled,
                aiSystemPrompt: aiPrompt,
                aiIncludeInventory: aiIncludeInv,
                aiIncludePrices: aiIncludePrices,
                aiChannels,
                globalOverrideEnabled: globalEnabled,
                globalOverrideMessage: globalMsg,
                globalOverrideStartHour: globalStartH === '' ? null : Number(globalStartH),
                globalOverrideEndHour: globalEndH === '' ? null : Number(globalEndH),
            });
            setTgToken('');
            setBaleToken('');
            await loadAll();
            showToast('تنظیمات ربات‌ها و اتوماسیون ذخیره شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleTestTg = async () => {
        setTestingTg(true);
        try {
            const res = await testTelegramBot({
                telegramBotToken: tgToken.trim() || undefined,
                telegramProxyUrl: tgProxyUrl.trim() || undefined,
                telegramProxyEnabled: tgProxyEnabled,
            });
            showToast(`اتصال موفق به ربات تلگرام: @${res.bot?.username || res.bot?.first_name}`, 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'تست اتصال تلگرام ناموفق بود', 'error');
        } finally {
            setTestingTg(false);
        }
    };

    const handleTestBale = async () => {
        setTestingBale(true);
        try {
            const res = await testBaleBot({ baleBotToken: baleToken.trim() || undefined });
            showToast(`اتصال موفق به ربات بله: @${res.bot?.username || res.bot?.first_name}`, 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'تست اتصال بله ناموفق بود', 'error');
        } finally {
            setTestingBale(false);
        }
    };

    const toggleAiChannel = (ch: string) => {
        setAiChannels((prev) => (prev.includes(ch) ? prev.filter((x) => x !== ch) : [...prev, ch]));
    };

    const handleAddRule = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!rName.trim() || !rReply.trim()) return;
        setAddingRule(true);
        try {
            await createAutoReplyRule({
                name: rName.trim(),
                enabled: true,
                priority: 10,
                channel: rChannel,
                matchType: rMatch,
                triggerKeyword: rKeyword.trim(),
                replyText: rReply.trim(),
                includeInventory: rInv,
                includePrices: rPrices,
            });
            setRName('');
            setRKeyword('');
            setRReply('');
            setRInv(false);
            setRPrices(false);
            const rs = await fetchAutoReplyRules();
            setRules(Array.isArray(rs) ? rs : []);
            showToast('قانون پاسخ خودکار ثبت شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در ایجاد قانون', 'error');
        } finally {
            setAddingRule(false);
        }
    };

    const handleToggleRule = async (r: OmniAutoReplyRule) => {
        try {
            await updateAutoReplyRule(r.id, {
                name: r.name,
                enabled: !r.enabled,
                priority: r.priority,
                channel: r.channel,
                matchType: r.match_type,
                triggerKeyword: r.trigger_keyword,
                replyText: r.reply_text,
                includeInventory: Boolean(r.include_inventory),
                includePrices: Boolean(r.include_prices),
            });
            const rs = await fetchAutoReplyRules();
            setRules(Array.isArray(rs) ? rs : []);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در تغییر وضعیت قانون', 'error');
        }
    };

    const handleDeleteRule = async (id: number) => {
        try {
            await deleteAutoReplyRule(id);
            setRules((prev) => prev.filter((r) => r.id !== id));
            showToast('قانون حذف شد.', 'success');
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در حذف قانون', 'error');
        }
    };

    const handleSimulate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!simText.trim()) return;
        setSimLoading(true);
        try {
            const res = await testAutomationReply({ text: simText.trim(), channel: simChannel });
            setSimResult(res);
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'خطا در شبیه‌سازی', 'error');
        } finally {
            setSimLoading(false);
        }
    };

    if (loading) {
        return <div className="p-8 text-center text-xs text-slate-400">در حال بارگذاری تنظیمات ربات و اتوماسیون...</div>;
    }

    return (
        <div className="space-y-6">
            {/* Bots & Proxy + AI Settings Form */}
            <form onSubmit={handleSaveConfig} className="space-y-5">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Telegram & Proxy */}
                    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-800 dark:text-white">اتصال ربات تلگرام و پروکسی</h3>
                            <span className="text-xs text-slate-500">
                                {cfg?.hasTelegramToken ? `توکن فعال (${cfg.telegramTokenHint})` : 'تنظیم‌نشده'}
                            </span>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">توکن ربات تلگرام (BotFather)</label>
                            <input
                                type="password"
                                dir="ltr"
                                disabled={!isAdmin}
                                value={tgToken}
                                onChange={(e) => setTgToken(e.target.value)}
                                placeholder={cfg?.hasTelegramToken ? 'برای تغییر توکن جدید وارد کنید' : '123456789:ABC...'}
                                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">
                                آدرس پروکسی تلگرام (HTTP / HTTPS / SOCKS5)
                            </label>
                            <input
                                type="text"
                                dir="ltr"
                                disabled={!isAdmin}
                                value={tgProxyUrl}
                                onChange={(e) => setTgProxyUrl(e.target.value)}
                                placeholder="socks5://user:pass@host:1080 یا http://host:7890"
                                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                            />
                        </div>
                        <div className="flex flex-wrap gap-4 text-xs">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" disabled={!isAdmin} checked={tgProxyEnabled} onChange={(e) => setTgProxyEnabled(e.target.checked)} />
                                استفاده از پروکسی برای تلگرام
                            </label>
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" disabled={!isAdmin} checked={tgPolling} onChange={(e) => setTgPolling(e.target.checked)} />
                                دریافت خودکار پیام‌های کاربران
                            </label>
                        </div>
                        {isAdmin && (
                            <button
                                type="button"
                                onClick={handleTestTg}
                                disabled={testingTg}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700"
                            >
                                {testingTg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 text-sky-600" />}
                                تست اتصال تلگرام
                            </button>
                        )}
                    </div>

                    {/* Bale Bot */}
                    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-800 dark:text-white">اتصال ربات بازو بله</h3>
                            <span className="text-xs text-slate-500">
                                {cfg?.hasBaleToken ? `توکن فعال (${cfg.baleTokenHint})` : 'تنظیم‌نشده'}
                            </span>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">
                                توکن ربات بله (در صورت خالی بودن از تنظیمات بله و پیامک خوانده می‌شود)
                            </label>
                            <input
                                type="password"
                                dir="ltr"
                                disabled={!isAdmin}
                                value={baleToken}
                                onChange={(e) => setBaleToken(e.target.value)}
                                placeholder={cfg?.hasBaleToken ? 'برای جایگزینی وارد کنید' : '123456:xxxx...'}
                                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                            />
                        </div>
                        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                            <input type="checkbox" disabled={!isAdmin} checked={balePolling} onChange={(e) => setBalePolling(e.target.checked)} />
                            دریافت خودکار پیام‌های کاربران ربات بله
                        </label>
                        {isAdmin && (
                            <div>
                                <button
                                    type="button"
                                    onClick={handleTestBale}
                                    disabled={testingBale}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700"
                                >
                                    {testingBale ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                                    تست اتصال ربات بله
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {/* AI & Global Override */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                                <Bot className="w-4 h-4 text-sky-600" />
                                پاسخگویی هوشمند با هوش مصنوعی
                            </h3>
                            <span className="text-[11px] text-slate-500">
                                {cfg?.geminiAvailable ? 'سرویس AI آماده' : 'GEMINI_API_KEY تعریف نشده'}
                            </span>
                        </div>
                        <div className="flex flex-wrap gap-4 text-xs">
                            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                                <input type="checkbox" disabled={!isAdmin} checked={autoReplyEnabled} onChange={(e) => setAutoReplyEnabled(e.target.checked)} />
                                موتور پاسخگویی خودکار فعال
                            </label>
                            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                                <input type="checkbox" disabled={!isAdmin} checked={aiEnabled} onChange={(e) => setAiEnabled(e.target.checked)} />
                                فعال‌سازی هوش مصنوعی
                            </label>
                        </div>
                        <div className="flex flex-wrap gap-4 text-xs">
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" disabled={!isAdmin} checked={aiIncludeInv} onChange={(e) => setAiIncludeInv(e.target.checked)} />
                                اتصال زنده به لیست موجودی خودروها
                            </label>
                            <label className="inline-flex items-center gap-2 cursor-pointer">
                                <input type="checkbox" disabled={!isAdmin} checked={aiIncludePrices} onChange={(e) => setAiIncludePrices(e.target.checked)} />
                                اتصال زنده به قیمت روز خودروها
                            </label>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {ALL_CHANNELS.map((c) => (
                                <button
                                    key={c.id}
                                    type="button"
                                    disabled={!isAdmin}
                                    onClick={() => toggleAiChannel(c.id)}
                                    className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
                                        aiChannels.includes(c.id)
                                            ? 'bg-sky-600 text-white border-sky-600'
                                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                    }`}
                                >
                                    {c.label}
                                </button>
                            ))}
                        </div>
                        <textarea
                            rows={4}
                            disabled={!isAdmin}
                            value={aiPrompt}
                            onChange={(e) => setAiPrompt(e.target.value)}
                            placeholder="دستورات اختصاصی به هوش مصنوعی (لحن پاسخگویی، قوانین قیمت‌دهی، نحوه دریافت شماره مشتری...)"
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                        />
                    </div>

                    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
                        <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                            <Shield className="w-4 h-4 text-amber-600" />
                            پاسخ سراسری در شرایط ویژه (اولویت اول)
                        </h3>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                            <input type="checkbox" disabled={!isAdmin} checked={globalEnabled} onChange={(e) => setGlobalEnabled(e.target.checked)} />
                            پاسخ به تمام پیام‌های ورودی با متن زیر
                        </label>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-[11px] text-slate-500 mb-1">از ساعت (تهران - اختیاری)</label>
                                <input
                                    type="number"
                                    min={0}
                                    max={23}
                                    disabled={!isAdmin}
                                    value={globalStartH}
                                    onChange={(e) => setGlobalStartH(e.target.value)}
                                    placeholder="مثلاً 20"
                                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] text-slate-500 mb-1">تا ساعت (تهران - اختیاری)</label>
                                <input
                                    type="number"
                                    min={0}
                                    max={23}
                                    disabled={!isAdmin}
                                    value={globalEndH}
                                    onChange={(e) => setGlobalEndH(e.target.value)}
                                    placeholder="مثلاً 8"
                                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                                />
                            </div>
                        </div>
                        <textarea
                            rows={4}
                            disabled={!isAdmin}
                            value={globalMsg}
                            onChange={(e) => setGlobalMsg(e.target.value)}
                            placeholder="مثال: هم‌اکنون خارج از ساعت کاری هستیم. پیام شما ثبت شد و فردا صبح کارشناسان ما تماس می‌گیرند."
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                        />
                    </div>
                </div>

                {isAdmin && (
                    <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold"
                    >
                        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                        ذخیره تمام تنظیمات ربات و هوش مصنوعی
                    </button>
                )}
            </form>

            {/* Keyword Automation Rules */}
            <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                    قوانین پاسخ خودکار بر اساس کلمه کلیدی (برابر با / شامل / شروع با)
                </h3>

                {isAdmin && (
                    <form onSubmit={handleAddRule} className="grid grid-cols-1 md:grid-cols-12 gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <input
                            type="text"
                            required
                            value={rName}
                            onChange={(e) => setRName(e.target.value)}
                            placeholder="عنوان قانون (مثلاً استعلام قیمت)"
                            className="md:col-span-3 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                        />
                        <select value={rChannel} onChange={(e) => setRChannel(e.target.value)} className="md:col-span-2 px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800">
                            <option value="all">همه کانال‌ها</option>
                            <option value="telegram">تلگرام</option>
                            <option value="bale">بله</option>
                            <option value="whatsapp">واتساپ</option>
                            <option value="chatbox">چت‌باکس سایت</option>
                        </select>
                        <select value={rMatch} onChange={(e) => setRMatch(e.target.value as any)} className="md:col-span-2 px-2 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800">
                            <option value="contains">شامل کلمه باشد</option>
                            <option value="equals">دقیقاً برابر باشد</option>
                            <option value="starts_with">شروع شود با</option>
                            <option value="all">همه پیام‌ها</option>
                        </select>
                        <input
                            type="text"
                            value={rKeyword}
                            onChange={(e) => setRKeyword(e.target.value)}
                            placeholder="کلمات با کاما (مثال: قیمت, موجودی, دنا)"
                            className="md:col-span-5 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                        />
                        <textarea
                            rows={2}
                            required
                            value={rReply}
                            onChange={(e) => setRReply(e.target.value)}
                            placeholder="متن پاسخ آماده..."
                            className="md:col-span-8 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                        />
                        <div className="md:col-span-4 flex flex-col justify-between gap-2">
                            <div className="flex flex-wrap gap-3 text-[11px]">
                                <label className="inline-flex items-center gap-1.5">
                                    <input type="checkbox" checked={rInv} onChange={(e) => setRInv(e.target.checked)} />
                                    پیوست موجودی
                                </label>
                                <label className="inline-flex items-center gap-1.5">
                                    <input type="checkbox" checked={rPrices} onChange={(e) => setRPrices(e.target.checked)} />
                                    پیوست قیمت‌ها
                                </label>
                            </div>
                            <button type="submit" disabled={addingRule} className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-800 text-white text-xs font-bold">
                                <Plus className="w-3.5 h-3.5" />
                                افزودن قانون
                            </button>
                        </div>
                    </form>
                )}

                <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right">
                        <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500">
                            <tr>
                                <th className="p-3 font-semibold">عنوان</th>
                                <th className="p-3 font-semibold">کانال</th>
                                <th className="p-3 font-semibold">شرط</th>
                                <th className="p-3 font-semibold">کلیدواژه</th>
                                <th className="p-3 font-semibold">پاسخ</th>
                                <th className="p-3 font-semibold">وضعیت</th>
                                {isAdmin && <th className="p-3 font-semibold">حذف</th>}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                            {rules.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="p-6 text-center text-slate-400">هنوز قانونی تعریف نشده است.</td>
                                </tr>
                            ) : (
                                rules.map((r) => (
                                    <tr key={r.id}>
                                        <td className="p-3 font-bold">{r.name}</td>
                                        <td className="p-3">{r.channel === 'all' ? 'همه' : r.channel}</td>
                                        <td className="p-3">
                                            {r.match_type === 'equals' ? 'برابر با' : r.match_type === 'starts_with' ? 'شروع با' : r.match_type === 'all' ? 'همه پیام‌ها' : 'شامل'}
                                        </td>
                                        <td className="p-3">{r.trigger_keyword || '—'}</td>
                                        <td className="p-3 max-w-xs truncate">{r.reply_text}</td>
                                        <td className="p-3">
                                            <button
                                                type="button"
                                                disabled={!isAdmin}
                                                onClick={() => handleToggleRule(r)}
                                                className={`text-xs font-bold ${r.enabled ? 'text-emerald-600' : 'text-slate-400'}`}
                                            >
                                                {r.enabled ? 'فعال' : 'غیرفعال'}
                                            </button>
                                        </td>
                                        {isAdmin && (
                                            <td className="p-3">
                                                <button type="button" onClick={() => handleDeleteRule(r.id)} className="text-rose-500 hover:text-rose-700">
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            </td>
                                        )}
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Interactive Simulator */}
            <form onSubmit={handleSimulate} className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                    <Play className="w-4 h-4 text-sky-600" />
                    شبیه‌ساز تست قوانین و هوش مصنوعی
                </h3>
                <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                    <select value={simChannel} onChange={(e) => setSimChannel(e.target.value as OmniChannel)} className="shrink-0 min-h-[40px] px-3 py-2 text-xs leading-normal rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white">
                        {ALL_CHANNELS.map((c) => (
                            <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                    </select>
                    <input
                        type="text"
                        value={simText}
                        onChange={(e) => setSimText(e.target.value)}
                        placeholder="یک پیام فرضی از مشتری بنویسید (مثلاً: قیمت تارا چنده؟)"
                        className="min-w-0 flex-1 w-full min-h-[40px] px-3 py-2 text-xs leading-normal rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-white"
                    />
                    <button type="submit" disabled={simLoading} className="shrink-0 whitespace-nowrap min-h-[40px] px-4 py-2 rounded-lg bg-sky-600 text-white text-xs font-bold">
                        {simLoading ? 'در حال بررسی...' : 'تست پاسخ'}
                    </button>
                </div>
                {simResult && (
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                        {simResult.matched && simResult.result ? (
                            <>
                                <div className="font-bold text-emerald-700 dark:text-emerald-400">
                                    پاسخ‌دهنده: {simResult.result.ruleName || simResult.result.source}
                                </div>
                                <p className="whitespace-pre-wrap leading-6 text-slate-800 dark:text-slate-100">{simResult.result.reply}</p>
                            </>
                        ) : (
                            <div className="text-slate-500">هیچ قانونی مطابقت نداشت و هوش مصنوعی غیرفعال یا در دسترس نیست.</div>
                        )}
                    </div>
                )}
            </form>
        </div>
    );
};
